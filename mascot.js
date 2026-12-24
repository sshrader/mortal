// Draws a coin's creature. Its color and ears come from the mint address, so each coin's is its own.
window.MortalMascot = (function () {
  var NS = 'http://www.w3.org/2000/svg';
  function seed(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
  function node(name, attrs, parent) { var e = document.createElementNS(NS, name); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }
  var WORDS = { thriving: 'Thriving', content: 'Content', hungry: 'Hungry', starving: 'Starving', fading: 'Fading', dead: 'Dead' };
  function art(mint, stage) {
    var h = seed(mint), hue = h % 360, ears = (h >>> 9) % 3, svg = node('svg', { viewBox: '0 0 100 100', role: 'img', 'aria-label': WORDS[stage] + ' mascot' });
    if (stage === 'dead') {
      node('path', { d: 'M24 90V40a26 26 0 0 1 52 0v50z', fill: '#77738c' }, svg);
      var t = node('text', { x: 50, y: 56, 'text-anchor': 'middle', 'font-size': 18, 'font-weight': 700, fill: '#1c1930' }, svg); t.textContent = 'RIP';
      node('rect', { x: 14, y: 88, width: 72, height: 6, rx: 3, fill: '#38325a' }, svg);
      return svg;
    }
    var light = { thriving: 70, content: 65, hungry: 55, starving: 45, fading: 35 }[stage], sat = stage === 'starving' || stage === 'fading' ? 25 : 70;
    var color = 'hsl(' + hue + ',' + sat + '%,' + light + '%)';
    if (ears === 0) node('path', { d: 'M22 36L24 8L44 24zM78 36L76 8L56 24z', fill: color }, svg);
    if (ears === 1) { node('circle', { cx: 26, cy: 24, r: 11, fill: color }, svg); node('circle', { cx: 74, cy: 24, r: 11, fill: color }, svg); }
    if (ears === 2) { node('path', { d: 'M50 22V7', stroke: color, 'stroke-width': 4 }, svg); node('circle', { cx: 50, cy: 7, r: 5, fill: color }, svg); }
    node('path', { d: 'M50 18C29 18 17 34 17 55v37l11-8 11 8 11-8 11 8 11-8 11 8V55C83 34 71 18 50 18z', fill: color }, svg);
    var weak = stage === 'starving' || stage === 'fading';
    [37, 63].forEach(function (x) {
      if (weak) node('path', { d: 'M' + (x - 6) + ' 48h12', stroke: '#12101c', 'stroke-width': 4, 'stroke-linecap': 'round' }, svg);
      else node('circle', { cx: x, cy: 48, r: stage === 'thriving' ? 7 : 5.5, fill: '#12101c' }, svg);
    });
    var mouth = { thriving: 'M39 63q11 14 22 0z', content: 'M41 65q9 8 18 0', hungry: 'M41 68h18', starving: 'M41 71q9 -8 18 0', fading: 'M41 71q9 -8 18 0' }[stage];
    node('path', { d: mouth, stroke: '#12101c', 'stroke-width': 3.5, fill: stage === 'thriving' ? '#12101c' : 'none', 'stroke-linecap': 'round' }, svg);
    return svg;
  }
  function span(ms) { var m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? m + ' min' : m < 2880 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : Math.floor(m / 1440) + ' d ' + Math.floor((m % 1440) / 60) + ' h'; }
  function line(life) {
    if (life.stage === 'dead') return 'Lived ' + span(life.diedAt - life.bornAt) + '. Died ' + new Date(life.diedAt).toLocaleString() + '.';
    if (life.stage === 'fading') return 'Out of time. Checking the last trades.';
    return span(life.diesAt - Date.now()) + ' left without another trade.';
  }
  function draw(box, mint, life, full) {
    box.textContent = '';
    if (!life) { box.textContent = 'The creature has not been checked yet.'; return; }
    box.appendChild(art(mint, life.stage));
    var t = document.createElement('div');
    var add = function (tag, text) { var e = document.createElement(tag); e.textContent = text; t.appendChild(e); };
    add('b', WORDS[life.stage]); add('p', line(life));
    if (full) add('small', life.meals + ' meal' + (life.meals === 1 ? '' : 's') + ' from ' + life.fedSol + ' SOL of outside trades. Each SOL traded adds ' + life.hoursPerSol + ' hours.');
    box.appendChild(t);
  }
  return { art: art, draw: draw, words: WORDS };
})();
