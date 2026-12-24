// Live-confirmed Kaisinel beam cue for Global Season 2, Level 1.
(function (data) {
  const act = data.texts.push({"en": "Jump over the beams!", "ko": "광선을 뛰어넘으세요!", "ja": "ビームをジャンプで飛び越えて！", "de": "Spring über die Strahlen!", "fr": "Sautez par-dessus les rayons !", "es": "¡Salta por encima de los rayos!", "pt": "Pule por cima dos feixes!", "ru": "Перепрыгните через лучи!", "zh-Hant": "跳過光束！", "zh-Hans": "跳过光束！"}) - 1;
  data.calls.push({
    k: "cast:1607060:kaisinel-s-illusion", t: "cast", id: 1607060,
    b: "kaisinel-s-illusion", act, region: "Global", npcCodes: [2980130],
  });
})(window.BOSS_CALLOUTS);
