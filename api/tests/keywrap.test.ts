import fs from "fs";
import path from "path";
import vm from "vm";
import crypto from "crypto";
const forge = require("node-forge");

const webCryptoSource = fs.readFileSync(path.resolve(__dirname, "../../web/assets/js/lib/CryptoFN.js"), "utf8");
const desktopCryptoSource = fs.readFileSync(path.resolve(__dirname, "../../desktop/app/assets/js/lib/CryptoFN.js"), "utf8");

function loadClientCrypto(source: string, withSubtle: boolean) {
	const sandbox: any = {
		appPlatform: "web",
		forge,
		CryptoJS: require("crypto-js"),
		btoa: (s: string) => Buffer.from(s, "binary").toString("base64"),
		atob: (s: string) => Buffer.from(s, "base64").toString("binary"),
		TextEncoder,
		TextDecoder,
		Uint8Array,
		globalThis: {
			forge,
			crypto: withSubtle ? crypto.webcrypto : { getRandomValues: (arr: Uint8Array) => crypto.randomFillSync(arr) }
		}
	};
	sandbox.globalThis.btoa = sandbox.btoa;
	sandbox.globalThis.atob = sandbox.atob;
	vm.createContext(sandbox);
	vm.runInContext(`${source}\nthis.CryptoFN = CryptoFN;`, sandbox);
	return sandbox.CryptoFN;
}

describe("Key Wrapping v2 Cross-Client Crypto Tests", () => {
	test("Web and Desktop CryptoFN round-trip v2 keys across WebCrypto and forge fallback", async () => {
		const WebCryptoFN = loadClientCrypto(webCryptoSource, true);
		const DesktopForgeCryptoFN = loadClientCrypto(desktopCryptoSource, false);

		const dataKey = WebCryptoFN.generateAESKey();
		const wrapped = await WebCryptoFN.wrapKey(dataKey, "Str0ng!Pass");
		expect(WebCryptoFN.isLegacyWrappedKey(wrapped)).toEqual(false);

		const unwrappedByDesktopForge = await DesktopForgeCryptoFN.unwrapKey(wrapped, "Str0ng!Pass");
		expect(unwrappedByDesktopForge).toEqual(dataKey);

		await expect(DesktopForgeCryptoFN.unwrapKey(wrapped, "WrongPass")).rejects.toThrow();

		const tampered = wrapped.slice(0, -2) + (wrapped.endsWith("A") ? "B" : "A");
		await expect(WebCryptoFN.unwrapKey(tampered, "Str0ng!Pass")).rejects.toThrow();
	}, 30000);

	test("Desktop and Web CryptoFN do not require node-forge in renderer", () => {
		expect(desktopCryptoSource).not.toContain('require("node-forge")');
		expect(webCryptoSource).not.toContain('require("node-forge")');
	});
});
