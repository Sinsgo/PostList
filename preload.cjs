const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld("api", {
  call: (k, v) => {
    const r = ipcRenderer.sendSync("postlist", k, v);
    if (r.error) throw Error(r.error);
    return r.value;
  },
  change: (cb) => ipcRenderer.on("change", () => cb()),
  inbox: (action) => ipcRenderer.invoke("inbox", action),
  link: (url) => ipcRenderer.invoke("link", url),
  path: (f) => webUtils.getPathForFile(f),
  mac: process.platform === "darwin",
});
