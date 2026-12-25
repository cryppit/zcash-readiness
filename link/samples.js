// The examples the payment link page offers. Mainnet addresses from Zcash Send Guard's payability vectors.
const UA = "u1m2p65qdnhexpfcmejjf6hjqd485xwfsrlf3cvc6wx5xhwrcq8myrdlqyhdpklz5d87ct0epfty0cr9d6q9fqtycx0j3vdhc2tzmkeejhtdqj3zrjqk3dd5ufpqkmueg89e6a6alvpaaxcx4fxsxqk4yj7g8dayn94d3afrsx66m3vq4rk03hc0ufmtkcm8wca7xja42f9kjau9708z7";
const OLD_UA = "u1l8xunezsvhq8fgzfl7404m450nwnd76zshscn6nfys7vyz2ywyh4cc5daaq0c7q2su5lqfh23sp7fkf3kt27ve5948mzpfdvckzaect2jtte308mkwlycj2u0eac077wu70vqcetkxf";
const TEX = "tex10wur2u9clts5dcpu2vc6qg93uzyj7cca2xm732";
const T1 = "t1V9mnyk5Z5cTNMCkLbaDwSskgJZucTLdgW";

export const SAMPLES = {
  good: `zcash:${UA}?amount=0.25&memo=T3JkZXIgMTA0Mg&message=Thanks%20for%20your%20order&label=Corner%20Shop`,
  old: `zcash:${OLD_UA}?amount=1&label=Donations`,
  memo: `zcash:${TEX}?amount=1&memo=aGk`,
  multi: `zcash:?address=${UA}&amount=1&address.1=${T1}&amount.1=0.5`,
};
