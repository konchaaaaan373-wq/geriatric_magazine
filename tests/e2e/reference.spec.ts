import { test,expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile, writeFile } from 'node:fs/promises';
import { referenceFixture } from '../unit/reference-fixture.ts';
import { renderReferenceReview,renderReferenceIndex } from '../../pipeline/reference/render.ts';

for (const width of [320,390,1440]) {
  test(`reference specimen: ${width}px reflow, sources and keyboard`,async({page},info)=>{
    await page.setViewportSize({width,height:width===1440?900:844});
    const b=referenceFixture(),css=await readFile('src/styles/global.css','utf8');
    await page.setContent(renderReferenceReview(b,css,b.pages[0]!.id));
    await expect(page.locator('h1')).toHaveCount(1);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await expect(page.getByText('≤ 12.5 模式単位',{exact:true})).toBeVisible();
    const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
    expect(result.violations).toEqual([]);
    const screenshot = info.outputPath(`reference-${width}.jpg`);
    await writeFile(screenshot, await page.screenshot({type:'jpeg',quality:85}));
    await info.attach(`reference-${width}.jpg`,{path:screenshot,contentType:'image/jpeg'});
    const region=page.getByRole('region',{name:/模式版.*基準表/});
    if(width<700){
      await region.focus();await page.keyboard.press('ArrowRight');
      await expect.poll(()=>region.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);
    }
    await page.locator('.citations a').first().click();
    await expect(page.locator('#source-specimen-source')).toBeInViewport();
    await page.getByText('人の監修で先に確認すること',{exact:true}).click();
    await expect(page.getByText('原典に移動できるか。',{exact:true})).toBeVisible();
  });
}
test('reference index is a private, linked catalog with one H1',async({page})=>{
  const b=referenceFixture(),css=await readFile('src/styles/global.css','utf8');
  await page.setViewportSize({width:390,height:844});await page.setContent(renderReferenceIndex(b,css));
  await expect(page.locator('h1')).toHaveCount(1);await expect(page.locator('meta[name=robots]')).toHaveAttribute('content','noindex,nofollow,noarchive');
  await expect(page.getByRole('link',{name:b.pages[0]!.title})).toHaveAttribute('href','specimen-page.html');
  expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations).toEqual([]);
});
