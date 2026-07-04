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

    // 0. 判斷 FVTT 版本（footer 的 #software-version 在初始 HTML 就有，最可靠；
    //    否則退回用 join 表單容器 id：v11 是 #join-game，v12 是 #join-game-form）。
    await page.waitForSelector('#join-game, #join-game-form');
    const version = await page.evaluate(() => {
      const m = document.querySelector('#software-version')?.textContent?.match(/Version\s+(\d+)/i);
      if (m) return Number(m[1]);
      if (document.querySelector('#join-game-form')) return 12;
      if (document.querySelector('#join-game')) return 11;
      return null;
    });
    console.log(`偵測到 FVTT v${version ?? '未知'}`);

    // 表單是由 JS 渲染進初始為空的 <template>，等使用者下拉真正出現才能操作。
    await page.waitForSelector('select[name="userid"]', { timeout: 30000 });

    // 1. 選擇使用者
    const result = await page.evaluate((name) => {
      const select = document.querySelector('select[name="userid"]');
      if (!select) return { ok: false, users: null };
      const options = Array.from(select.options).filter((o) => o.value); // 略過 placeholder
      const target = options.find((opt) => opt.text.trim() === name);
      if (!target) return { ok: false, users: options.map((o) => o.text.trim()) };
      select.value = target.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true };
    }, username);
    if (!result.ok) {
      const list = result.users?.length ? `（可用使用者：${result.users.join('、')}）` : '';
      throw new Error(`登入失敗：找不到使用者「${username}」${list}`);
    }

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