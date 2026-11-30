import type { ReferenceBundle } from '../../pipeline/reference/types.ts';
/** Layout/testing data only. Values are arbitrary and are not medical criteria. */
export function referenceFixture(): ReferenceBundle {
  return {
    schema_version:'work-reference/1',visibility:'private_review',not_human_medical_approval:true,checked_on:'2026-11-30',
    created_by:{kind:'ai',provider:'test',model:'synthetic'},
    sources:[{id:'specimen-source',title:'表示試験用の模式出典（実在の文献ではありません）',url:'https://example.org/reference-specimen',kind:'original',edition:'模式版',checked_on:'2026-11-30',scope:'official_document',rights:{status:'cc_by',basis_url:'https://example.org/reference-specimen',note:'自作の表示試験。第三者の尺度・図ではありません。'}}],
    pages:[{id:'specimen-page',title:'表示見本：定義と評価基準を確かめる',dek:'表示確認用の模式データです。実在の医学的定義・診断基準ではありません。',taxonomy:'concept',definition:{id:'specimen-definition',text:'このページは、定義から基準と原典へ移動する表示を確かめるものです。',citations:[{source_id:'specimen-source',locator:'模式位置'}]},sections:[{id:'specimen-purpose',heading:'評価の目的を区別する',paragraphs:[{id:'specimen-paragraph',text:'長い日本語の見出し、本文、比較表と原典への近道を、狭い画面でも確認します。',citations:[{source_id:'specimen-source',locator:'模式位置'}]}]}],timeline:[{year:'模式版',text:'この年表は表示確認専用です。',citations:[{source_id:'specimen-source',locator:'模式位置'}]}],criteria:[{id:'specimen-criterion',edition:'模式版（医学的な値ではありません）',role:'assessment',component:'表示試験用の測定値',population:'模式的な集団',age:'対象年齢は設定していません',sex:'all',method:'模式測定法',normalization:'模式補正',comparator:'<=',value:12.5,unit:'模式単位',source_id:'specimen-source',locator:'模式表',ai_check:'primary_checked',note:'表示試験用。診断や患者の判定には使えません。'}],review_questions:['原典に移動できるか。'],related:[{label:'模式的な原典',url:'https://example.org/reference-specimen'}]}],
  };
}
