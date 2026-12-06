import {expect, test} from '@playwright/test';
import {getPadBody, goToNewPad} from 'ep_etherpad-lite/tests/frontend-new/helper/padHelper';

test.beforeEach(async ({page}) => {
  await goToNewPad(page);
});

test.describe('ep_embedmedia', () => {
  test('inserts an iframe into the pad', async ({page}) => {
    await page.locator('.buttonicon-embed-media').click();
    const iframeMarkup = `
        <iframe width="560" height="315"
        src="https://www.youtube.com/embed/AqTMAkNc6nA"
        frameborder="0"
        allowfullscreen></iframe>`;
    await page.locator('#embedMediaSrc').fill(iframeMarkup);
    await page.locator('#doEmbedMedia').click();

    const padBody = await getPadBody(page);
    await expect(padBody.locator('.media').first()).toBeVisible({timeout: 15_000});
    await expect(padBody.locator('iframe').first()).toHaveCount(1);
    await expect(padBody.locator('img')).toHaveCount(0);
  });
});

test.describe('ep_embedmedia sanitizer', () => {
  test('a YouTube link becomes an embed iframe', async ({page}) => {
    await page.locator('.buttonicon-embed-media').click();
    await page.locator('#embedMediaSrc').fill('https://www.youtube.com/watch?v=AqTMAkNc6nA');
    await page.locator('#doEmbedMedia').click();

    const padBody = await getPadBody(page);
    await expect(padBody.locator('.media iframe').first())
        .toHaveAttribute('src', 'https://www.youtube.com/embed/AqTMAkNc6nA', {timeout: 15_000});
  });

  test('strips event handlers and script URLs from embed code', async ({page}) => {
    const dialogs: string[] = [];
    page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
    await page.locator('.buttonicon-embed-media').click();
    await page.locator('#embedMediaSrc').fill(
        '<iframe src="https://www.youtube.com/embed/AqTMAkNc6nA" ' +
        'onload="alert(\'onload\')" srcdoc="<script>parent.alert(1)</script>"></iframe>' +
        '<iframe src="javascript:alert(\'js\')"></iframe>');
    await page.locator('#doEmbedMedia').click();

    const padBody = await getPadBody(page);
    const iframes = padBody.locator('.media iframe');
    await expect(iframes).toHaveCount(1, {timeout: 15_000});
    await expect(iframes.first()).toHaveAttribute('src', 'https://www.youtube.com/embed/AqTMAkNc6nA');
    expect(await iframes.first().getAttribute('onload')).toBeNull();
    expect(await iframes.first().getAttribute('srcdoc')).toBeNull();
    await page.waitForTimeout(1000);
    expect(dialogs).toEqual([]);
  });
});
