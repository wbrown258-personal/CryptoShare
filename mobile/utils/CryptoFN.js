const CryptoJS = require("react-native-crypto-js");
const atob = require("atob");
const btoa = require("btoa");
const forge = require("node-forge");

import { RSA } from "react-native-rsa-native";
import Aes from "react-native-aes-crypto";

/**
 * A class with static methods to simplify the use of cryptographic functions throughout the application.
 */
export default class CryptoFN {
	static keyWrap = {
		version: 2,
		kdf: "PBKDF2-SHA512",
		iterations: 210000,
		minIterations: 210000,
		maxIterations: 10000000
	};

	/**
	 * @param {ArrayBuffer} data - The file data as an ArrayBuffer.
	 * @returns {string} - An encoded string version of the file data.
	 */
	static encode(data) {
		return String.fromCharCode.apply(null, new Uint8Array(data));
	}

	/**
	 * @param {string} plaintext - The string to encrypt.
	 * @param {string} password - The encryption password.
	 * @returns {string} - The ciphertext.
	 */
	static encryptAES(plaintext, password) {
		let encrypted = CryptoJS.AES.encrypt(plaintext, password);
		return encrypted.toString();
	}

	/**
	 * @param {string} ciphertext - The string to decrypt.
	 * @param {string} password - The decryption password.
	 * @returns {string} - The plaintext.
	 */
	static decryptAES(ciphertext, password) {
		let decrypted = CryptoJS.AES.decrypt(ciphertext, password);
		return decrypted.toString(CryptoJS.enc.Utf8);
	}

	/**
	 * @param {string} plaintext - The string to encrypt.
	 * @param {string} publicKey - The public RSA key to encrypt the data with.
	 * @returns {Promise} - A Base64 encoded version of the ciphertext.
	 */
	static encryptRSA(plaintext, publicKey) {
		return RSA.encrypt(plaintext, publicKey);
	}

	/**
	 * @param {string} ciphertext - The string to decrypt.
	 * @param {string} privateKey - The private RSA key to decrypt the data with.
	 * @returns {Promise} - The plaintext.
	 */
	static decryptRSA(ciphertext, privateKey) {
		return RSA.decrypt(ciphertext, privateKey);
	}

	/**
	 * Generates a random 256-bit AES key using the platform's CSPRNG.
	 * @returns {Promise<string>} - The AES key (Base64).
	 */
	static async generateAESKey() {
		return forge.util.encode64(await CryptoFN.randomBytes(32));
	}

	/**
	 * Encrypts the user's AES key with their password. The wrapping key is derived with PBKDF2-HMAC-SHA512 and a random salt, and the AES key is encrypted with AES-256-GCM. Must stay compatible with the web and desktop CryptoFN.
	 * @param {string} key - The user's AES key.
	 * @param {string} password - The user's password.
	 * @returns {Promise<string>} - The wrapped key (versioned JSON).
	 */
	static async wrapKey(key, password) {
		let iterations = CryptoFN.keyWrap.iterations;
		let salt = forge.util.encode64(await CryptoFN.randomBytes(16));
		let iv = await CryptoFN.randomBytes(12);

		let wrappingKey = await CryptoFN.deriveWrappingKey(password, salt, iterations);

		let cipher = forge.cipher.createCipher("AES-GCM", wrappingKey);
		cipher.start({ iv:iv, tagLength:128 });
		cipher.update(forge.util.createBuffer(forge.util.encodeUtf8(key)));
		cipher.finish();

		return JSON.stringify({
			v: CryptoFN.keyWrap.version,
			kdf: CryptoFN.keyWrap.kdf,
			iterations: iterations,
			salt: salt,
			iv: forge.util.encode64(iv),
			data: forge.util.encode64(cipher.output.getBytes() + cipher.mode.tag.getBytes())
		});
	}

	/**
	 * Decrypts the user's AES key with their password. Supports both the current format and the legacy CryptoJS passphrase format.
	 * @param {string} wrapped - The wrapped key.
	 * @param {string} password - The user's password.
	 * @returns {Promise<string>} - The AES key.
	 */
	static async unwrapKey(wrapped, password) {
		if(CryptoFN.isLegacyWrappedKey(wrapped)) {
			let key = CryptoFN.decryptAES(wrapped, password);
			if(typeof key !== "string" || key.trim() === "") {
				throw new Error("Couldn't decrypt encryption key.");
			}
			return key;
		}

		let parsed = CryptoFN.parseWrappedKey(wrapped);

		let wrappingKey = await CryptoFN.deriveWrappingKey(password, parsed.salt, parsed.iterations);

		let decipher = forge.cipher.createDecipher("AES-GCM", wrappingKey);
		decipher.start({ iv:parsed.iv, tagLength:128, tag:forge.util.createBuffer(parsed.data.slice(-16)) });
		decipher.update(forge.util.createBuffer(parsed.data.slice(0, -16)));

		if(!decipher.finish()) {
			throw new Error("Couldn't decrypt encryption key.");
		}

		return forge.util.decodeUtf8(decipher.output.getBytes());
	}

	/**
	 * @param {string} wrapped - The wrapped key.
	 * @returns {boolean} - Whether the key was wrapped using the legacy CryptoJS passphrase format, and should be re-wrapped.
	 */
	static isLegacyWrappedKey(wrapped) {
		return typeof wrapped === "string" && !wrapped.trim().startsWith("{");
	}

	static parseWrappedKey(wrapped) {
		let parsed;

		try {
			parsed = JSON.parse(wrapped);
		} catch(error) {
			throw new Error("Invalid encryption key format.");
		}

		let { version, kdf, minIterations, maxIterations } = CryptoFN.keyWrap;

		if(parsed?.v !== version || parsed?.kdf !== kdf) {
			throw new Error("Unsupported encryption key format.");
		}

		if(!Number.isInteger(parsed.iterations) || parsed.iterations < minIterations || parsed.iterations > maxIterations) {
			throw new Error("Invalid encryption key parameters.");
		}

		if(typeof parsed.salt !== "string" || parsed.salt.length < 16 || typeof parsed.iv !== "string" || typeof parsed.data !== "string") {
			throw new Error("Invalid encryption key format.");
		}

		let iv = forge.util.decode64(parsed.iv);
		let data = forge.util.decode64(parsed.data);

		if(iv.length !== 12 || data.length <= 16) {
			throw new Error("Invalid encryption key format.");
		}

		return { iterations:parsed.iterations, salt:parsed.salt, iv:iv, data:data };
	}

	/**
	 * Uses the native PBKDF2 implementation, which is HMAC-SHA512 with the UTF-8 encoded password and salt.
	 * @returns {Promise<string>} - A 256-bit key as a binary string.
	 */
	static async deriveWrappingKey(password, salt, iterations) {
		let derived = await Aes.pbkdf2(password, salt, iterations, 256);
		return forge.util.hexToBytes(derived);
	}

	/**
	 * @returns {Promise<string>} - Random bytes from the native CSPRNG as a binary string.
	 */
	static async randomBytes(length) {
		let hex = await Aes.randomKey(length);
		let bytes = forge.util.hexToBytes(hex);

		if(bytes.length !== length) {
			throw new Error("Couldn't generate random bytes.");
		}

		return bytes;
	}
}
