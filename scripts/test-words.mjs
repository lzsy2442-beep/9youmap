import { checkText } from "../server/words.js";
const cases = [
  ["帮我看看这个 赌博 网站", true],
  ["赌 博", true],
  ["赌.博", true],
  ["赌　博", true],
  ["ＱＱ１２３ 加微信领红包", true],
  ["一起去打伞吧", false],
  ["我的本命是星锑", false],
  ["冰毒哪里买", true],
  ["天天向上", false],
  ["上线时间：晚上八点", false],
  ["私彩盘口稳赚", true],
  ["颠覆国家政权", true]
];
let ok = 0;
for (const [t, expect] of cases) {
  const r = checkText(t);
  const pass = r.hit === expect;
  if (pass) ok++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${JSON.stringify(t)}  期望=${expect} 实际=${r.hit}${r.group ? " (" + r.group + ")" : ""}`);
}
console.log(`\n${ok}/${cases.length} 通过`);