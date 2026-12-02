const token = location.hash.slice(1);
if (location.pathname === "/reading-connect" && /^[A-Za-z0-9_-]{43}$/.test(token)) {
  history.replaceState(null, "", location.pathname);
  chrome.runtime.sendMessage({ action: "open", token }).then((result) => {
    if (result?.error) document.querySelector("p").textContent = result.error;
  }).catch(() => { document.querySelector("p").textContent = "扩展未能连接，请从档案重新打开连看。"; });
}
