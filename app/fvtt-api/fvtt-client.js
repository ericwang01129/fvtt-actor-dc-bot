const puppeteer = require('puppeteer');

async function launchBrowser(url, username, password) {
  const browser = await puppeteer.launch({
    headless: "new",
    args: [
      '--no-sandbox',
      '--disable-gpu',
      '--window-size=1920,1080',
    ]
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080 });

  try {
    await page.goto(url);
    await page.waitForSelector('#join-game-form');

    // 1. 選擇使用者
    const ok = await page.evaluate((name) => {
      const select = document.querySelector('select[name="userid"]');
      if (!select) return false;
      const options = Array.from(select.options);
      const target = options.find(opt => opt.text.trim() === name);
      if (!target) return false;
      select.value = target.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }, username);
    if (!ok) throw new Error("登入失敗：找不到使用者");

    // 2. 輸入密碼並點擊登入
    await page.type('input[name="password"]', password);
    await page.click('button[name="join"]');

    // 3. 監控登入結果
    await Promise.race([
      page.waitForSelector('#ui-middle', { timeout: 10000 }),
      page.waitForSelector('li.notification.error:not(.permanent)', { timeout: 10000 })
    ]);

    const errorElement = await page.$('li.notification.error:not(.permanent)');
    if (errorElement) {
      const errMsg = await errorElement.evaluate(el => el.innerText);
      throw new Error(`登入失敗：${errMsg.replace(/\s+/g, ' ').trim()}`);
    }

    return { browser, page };
  } catch (e) {
    await browser.close().catch(() => {});
    throw e;
  }
}

async function executeInFVTT(page, cmd) {
  return await page.evaluate((c) => {
    try {
      let res = window.eval(c);

      // 處理特殊資料結構，但不強迫轉型
      if (res instanceof Map || res instanceof Set) return Array.from(res);

      return res;
    } catch (e) { return "執行錯誤: " + e.message; }
  }, cmd);
}

module.exports = { launchBrowser, executeInFVTT };