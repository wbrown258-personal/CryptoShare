/**
 * A class with static methods to simplify the use of cryptographic functions throughout the application.
 */
class CryptoFN {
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
	 * @returns {string} - A Base64 encoded version of the ciphertext.
	 */
	static encryptRSA(plaintext, publicKey) {
		return new Promise((resolve) => {
			let forgeLib = CryptoFN.getForge();
			publicKey = forgeLib.pki.publicKeyFromPem(publicKey);
			resolve(btoa(publicKey.encrypt(plaintext, "RSA-OAEP")));
		});
	}

	/**
	 * @param {string} ciphertext - The string to decrypt.
	 * @param {string} privateKey - The private RSA key to decrypt the data with.
	 * @returns {string} - The plaintext.
	 */
	static decryptRSA(ciphertext, privateKey) {
		return new Promise((resolve) => {
			let forgeLib = CryptoFN.getForge();
			privateKey = forgeLib.pki.privateKeyFromPem(privateKey);
			resolve(privateKey.decrypt(atob(ciphertext), "RSA-OAEP"));
		});
	}

	/**
	 * Generates a random 256-bit AES key using the browser's CSPRNG.
	 * @returns {string} - The AES key (Base64).
	 */
	static generateAESKey() {
		return CryptoFN.bytesToBase64(CryptoFN.randomBytes(32));
	}

	/**
	 * Encrypts the user's AES key with their password. The wrapping key is derived with PBKDF2-HMAC-SHA512 and a random salt, and the AES key is encrypted with AES-256-GCM. The salt is the UTF-8 encoding of a Base64 string so that mobile's native PBKDF2 (which takes a string salt) produces the same result.
	 * @param {string} key - The user's AES key.
	 * @param {string} password - The user's password.
	 * @returns {Promise<string>} - The wrapped key (versioned JSON).
	 */
	static async wrapKey(key, password) {
		let iterations = CryptoFN.keyWrap.iterations;
		let salt = CryptoFN.bytesToBase64(CryptoFN.randomBytes(16));
		let iv = CryptoFN.randomBytes(12);

		let wrappingKey = await CryptoFN.deriveWrappingKey(password, salt, iterations);
		let data = await CryptoFN.encryptGCM(new TextEncoder().encode(key), wrappingKey, iv);

		return JSON.stringify({
			v: CryptoFN.keyWrap.version,
			kdf: CryptoFN.keyWrap.kdf,
			iterations: iterations,
			salt: salt,
			iv: CryptoFN.bytesToBase64(iv),
			data: CryptoFN.bytesToBase64(data)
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
		let decrypted = await CryptoFN.decryptGCM(parsed.data, wrappingKey, parsed.iv);

		return new TextDecoder().decode(decrypted);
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

		let iv = CryptoFN.base64ToBytes(parsed.iv);
		let data = CryptoFN.base64ToBytes(parsed.data);

		if(iv.length !== 12 || data.length <= 16) {
			throw new Error("Invalid encryption key format.");
		}

		return { iterations:parsed.iterations, salt:parsed.salt, iv:iv, data:data };
	}

	/**
	 * @param {string} password - The user's password.
	 * @param {string} salt - The salt.
	 * @param {number} iterations - The PBKDF2 iteration count.
	 * @returns {Promise<Uint8Array>} - A 256-bit key.
	 */
	static async deriveWrappingKey(password, salt, iterations) {
		let subtle = CryptoFN.getSubtle();

		if(subtle) {
			let encoder = new TextEncoder();
			let baseKey = await subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
			let bits = await subtle.deriveBits({ name:"PBKDF2", hash:"SHA-512", salt:encoder.encode(salt), iterations:iterations }, baseKey, 256);
			return new Uint8Array(bits);
		}

		let forgeLib = CryptoFN.getForge();
		let derived = forgeLib.pkcs5.pbkdf2(forgeLib.util.encodeUtf8(password), forgeLib.util.encodeUtf8(salt), iterations, 32, forgeLib.md.sha512.create());
		return CryptoFN.binaryToBytes(derived);
	}

	/**
	 * @returns {Promise<Uint8Array>} - The ciphertext followed by the 128-bit authentication tag.
	 */
	static async encryptGCM(plaintext, key, iv) {
		let subtle = CryptoFN.getSubtle();

		if(subtle) {
			let cryptoKey = await subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
			return new Uint8Array(await subtle.encrypt({ name:"AES-GCM", iv:iv, tagLength:128 }, cryptoKey, plaintext));
		}

		let forgeLib = CryptoFN.getForge();
		let cipher = forgeLib.cipher.createCipher("AES-GCM", CryptoFN.bytesToBinary(key));
		cipher.start({ iv:CryptoFN.bytesToBinary(iv), tagLength:128 });
		cipher.update(forgeLib.util.createBuffer(CryptoFN.bytesToBinary(plaintext)));
		cipher.finish();
		return CryptoFN.binaryToBytes(cipher.output.getBytes() + cipher.mode.tag.getBytes());
	}

	/**
	 * @param {Uint8Array} data - The ciphertext followed by the 128-bit authentication tag.
	 * @returns {Promise<Uint8Array>} - The plaintext. Throws if authentication fails.
	 */
	static async decryptGCM(data, key, iv) {
		let subtle = CryptoFN.getSubtle();

		if(subtle) {
			let cryptoKey = await subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
			try {
				return new Uint8Array(await subtle.decrypt({ name:"AES-GCM", iv:iv, tagLength:128 }, cryptoKey, data));
			} catch(error) {
				throw new Error("Couldn't decrypt encryption key.");
			}
		}

		let forgeLib = CryptoFN.getForge();
		let decipher = forgeLib.cipher.createDecipher("AES-GCM", CryptoFN.bytesToBinary(key));
		decipher.start({ iv:CryptoFN.bytesToBinary(iv), tagLength:128, tag:forgeLib.util.createBuffer(CryptoFN.bytesToBinary(data.slice(data.length - 16))) });
		decipher.update(forgeLib.util.createBuffer(CryptoFN.bytesToBinary(data.slice(0, data.length - 16))));

		if(!decipher.finish()) {
			throw new Error("Couldn't decrypt encryption key.");
		}

		return CryptoFN.binaryToBytes(decipher.output.getBytes());
	}

	// Web Crypto is only available in secure contexts (HTTPS or localhost). Forge is used as a fallback.
	static getSubtle() {
		return globalThis.crypto?.subtle;
	}

	static getForge() {
		if(typeof forge !== "undefined") {
			return forge;
		}

		// With nodeIntegration, forge.js's UMD wrapper exports through CommonJS and defines no global.
		if(typeof appPlatform !== "undefined" && appPlatform === "app") {
			return require("node-forge");
		}

		return globalThis.forge;
	}

	static randomBytes(length) {
		let bytes = new Uint8Array(length);
		globalThis.crypto.getRandomValues(bytes);
		return bytes;
	}

	static bytesToBinary(bytes) {
		let binary = "";
		for(let i = 0; i < bytes.length; i++) {
			binary += String.fromCharCode(bytes[i]);
		}
		return binary;
	}

	static binaryToBytes(binary) {
		let bytes = new Uint8Array(binary.length);
		for(let i = 0; i < binary.length; i++) {
			bytes[i] = binary.charCodeAt(i);
		}
		return bytes;
	}

	static bytesToBase64(bytes) {
		return btoa(CryptoFN.bytesToBinary(bytes));
	}

	static base64ToBytes(base64) {
		return CryptoFN.binaryToBytes(atob(base64));
	}

	/**
	 * Generate a public and private RSA key pair.
	 * @returns {Object} - An object containing both the public and private key.
	 */
	static generateRSAKeys() {
		let rsa = forge.pki.rsa;

		return new Promise((resolve, reject) => {
			rsa.generateKeyPair({ bits:2048, workers:-1 }, (error, keys) => {
				if(error) {
					reject(error);
				} else {
					resolve({ publicKey:forge.pki.publicKeyToPem(keys.publicKey), privateKey:forge.pki.privateKeyToPem(keys.privateKey) });
				}
			});
		});
	}
}