const { contextBridge, ipcRenderer } = require("electron");

// The only main process functionality the renderer can reach.
contextBridge.exposeInMainWorld("cryptoShareDesktop", {
	getItem: (key) => ipcRenderer.invoke("getItem", { key:String(key) }),
	setItem: (key, value) => ipcRenderer.invoke("setItem", { key:String(key), value:value }),
	removeItem: (key) => ipcRenderer.invoke("removeItem", { key:String(key) }),
	setWindowState: (state) => {
		if(["closed", "minimized", "maximized"].includes(state)) {
			ipcRenderer.send("set-window-state", state);
		}
	}
});
