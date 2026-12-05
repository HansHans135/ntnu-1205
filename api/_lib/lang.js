// AI 回傳的文字要是中文：模型偶爾會回英文，這時當作失敗，讓前端改用離線模板，畫面上就不會出現英文的戰報、罪名或寶物名。
// 規則：至少有一個漢字，而且漢字佔「漢字＋英文字母」的六成以上（夾幾個英文單字，例如 commit、App，還是算中文）。

const HAN = /\p{Script=Han}/gu;
const LATIN = /[A-Za-z]/g;

export function isChinese(text) {
  const s = String(text || '');
  const han = (s.match(HAN) || []).length;
  const latin = (s.match(LATIN) || []).length;
  return han > 0 && han / (han + latin) >= 0.6;
}
