const sessionStore = new Map(); // 格式: { key: { browser, page, refCount, passwordHash } }
const accessTokens = new Map(); // { token: { key, username, lastUsed } }

module.exports = {
  // --- 瀏覽器實例管理 ---
  getInstance: (key) => sessionStore.get(key),
  getAllInstances: () => [...sessionStore],
  setBrowserInstance: (key, browser, page, passwordHash) => {
    sessionStore.set(key, { browser, page, refCount: 0, passwordHash, lastUsed: Date.now() });
  },

  // --- Token 與 Session 管理 ---
  addToken: (token, key, username) => {
    accessTokens.set(token, { key, username, lastUsed: Date.now() });
    const instance = sessionStore.get(key);
    if (instance) instance.refCount++;
  },

  deleteToken: async (token) => {
    const data = accessTokens.get(token);
    if (!data) return false;

    const instance = sessionStore.get(data.key);
    if (instance) {
      instance.refCount--;
      if (instance.refCount <= 0) {
        await instance.browser.close().catch(() => {});
        sessionStore.delete(data.key);
      }
    }
    accessTokens.delete(token);

    return true;
  },

  getTokenData: (token) => accessTokens.get(token),

  // --- 維護與關閉 ---
  cleanup: async (timeoutMs) => {
    const now = Date.now();
    for (const [key, session] of sessionStore.entries()) {
      if (now - session.lastUsed > timeoutMs && session.refCount <= 0) {
        await session.browser.close().catch(() => {});
        sessionStore.delete(key);
      }
    }
  },

  forceShutdownAll: async () => {
    for (const [key, session] of sessionStore.entries()) {
      await session.browser.close().catch(() => {});
    }
    sessionStore.clear();
    accessTokens.clear();
  }
};