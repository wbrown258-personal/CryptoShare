// The app's platform ("web" or "app") depends on the ID of the document element.
const appPlatform = document.documentElement.id;

// On the desktop app, the preload script exposes a small API for storage and window controls. It's null on the web app.
const desktopBridge = (appPlatform === "app" && window.cryptoShareDesktop) ? window.cryptoShareDesktop : null;

// On the desktop app, localStorage doesn't persist. Instead of using an if statement every time localStorage is used (or "electron-store" accessed through the desktop bridge), an object called "appStorage" is used as a drop-in replacement for localStorage that takes care of everything.
const appStorage = {
	setItem(key, value) {
		return new Promise(async (resolve, reject) => {
			try {
				if(appPlatform === "web" || appBypass()) {
					localStorage.setItem(key, value);
					resolve();
				} else {
					desktopBridge.setItem(key, value).then((response) => {
						resolve(response);
					}).catch(error => {
						reject(error);
					});
				}
			} catch(error) {
				reject(error);
			}
		});
	},

	getItem(key) {
		return new Promise(async (resolve, reject) => {
			try {
				if(appPlatform === "web" || appBypass()) {
					let data = localStorage.getItem(key) || "";
					resolve(data);
				} else {
					desktopBridge.getItem(key).then((response) => {
						resolve(response);
					}).catch(error => {
						reject(error);
					});
				}
			} catch(error) {
				reject(error);
			}
		});
	},

	removeItem(key) {
		return new Promise(async (resolve, reject) => {
			try {
				if(appPlatform === "web" || appBypass()) {
					localStorage.removeItem(key);
					resolve();
				} else {
					desktopBridge.removeItem(key).then((response) => {
						resolve(response);
					}).catch(error => {
						reject(error);
					});
				}
			} catch(error) {
				reject(error);
			}
		});
	}
};

// Toggles between the web and desktop app.
function appToggle() {
	if(appBypass()) {
		document.documentElement.id = "web";
		document.documentElement.removeAttribute("data-bypass");
	} else {
		document.documentElement.id = "app";
		document.documentElement.setAttribute("data-bypass", "enabled");
	}
	
	divBackground.style.height = "0";

	setTimeout(() => {
		divBackground.style.height = "100%";
	}, 50);
}

// Determines whether or not the app bypass mode is enabled, which allows for easier debugging.
function appBypass() {
	return (document.documentElement.getAttribute("data-bypass") === "enabled");
}