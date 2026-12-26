import { chromium } from 'playwright';
import { parseHouseItems } from './parse.js';

const TIME_OUT = 15000;

export const createCrawler = ({
  userAgent,
  itemSelector = '.item',
  infoSelector = '.item-info-title',
  executablePath,
} = {}) =>
  async function fetchHouses(url) {
    const browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ['--disable-blink-features=AutomationControlled'],
    });
    try {
      const context = await browser.newContext({ userAgent });
      await context.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      });
      const page = await context.newPage();
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector(infoSelector, { timeout: TIME_OUT });
      const houses = await page.$$eval(itemSelector, parseHouseItems);
      return houses.filter((h) => h.id);
    } finally {
      await browser.close();
    }
  };
