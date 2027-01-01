import type { Yard } from '../../molecular/outdoors/yard.js';
import { floating } from '../../molecular/outdoors/yard.js';
import { drawSky, noise, type Room } from './outside.js';

/** What a thing looks like, where there is a small picture of it. Anything else is a box with its name on. */
const LOOKS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:i?phone|smartphone|mobile|cell phone|android)/, '\u{1F4F1}'], [/^(?:laptop|macbook|notebook computer)/, '\u{1F4BB}'], [/^(?:computer|pc|monitor|screen)/, '\u{1F5A5}\uFE0F'], [/^(?:tv|television)/, '\u{1F4FA}'], [/^(?:head|ear|air)p?/, '\u{1F3A7}'], [/^(?:battery|power bank)/, '\u{1F50B}'], [/^camera/, '\u{1F4F7}'], [/^(?:watch|clock)/, '\u231A'],
  [/^(?:car|sedan|tesla)$/, '\u{1F697}'], [/^taxi/, '\u{1F695}'], [/^(?:truck|lorry)/, '\u{1F69A}'], [/^(?:van|caravan|camper)/, '\u{1F690}'], [/^bus/, '\u{1F68C}'], [/^(?:motor|moped)/, '\u{1F3CD}\uFE0F'], [/^scooter/, '\u{1F6F5}'], [/^(?:bike|bicycle)/, '\u{1F6B2}'], [/^(?:plane|aeroplane|airplane|jet)/, '\u2708\uFE0F'], [/^(?:boat|ship|yacht)/, '\u26F5'], [/^(?:canoe|kayak)/, '\u{1F6F6}'], [/^helicopter/, '\u{1F681}'], [/^(?:train|tram)/, '\u{1F686}'],
  [/^(?:house|home|cabin|shed|barn)/, '\u{1F3E0}'], [/^building/, '\u{1F3E2}'], [/^tent/, '\u26FA'], [/^(?:umbrella|parasol)/, '\u2602\uFE0F'], [/^kite/, '\u{1FA81}'], [/^palm/, '\u{1F334}'], [/^pine/, '\u{1F332}'], [/^(?:tree|oak)/, '\u{1F333}'], [/^(?:flower|rose)/, '\u{1F339}'], [/^cactus/, '\u{1F335}'], [/^(?:plant|houseplant|grass)/, '\u{1FAB4}'], [/^lea(?:f|ves)/, '\u{1F342}'], [/^feather/, '\u{1FAB6}'],
  [/^(?:chair|garden chair|stool)/, '\u{1FA91}'], [/^(?:sofa|couch|armchair)/, '\u{1F6CB}\uFE0F'], [/^(?:bed|mattress)/, '\u{1F6CF}\uFE0F'], [/^(?:bin|wheelie|trash|dustbin)/, '\u{1F5D1}\uFE0F'], [/^bucket/, '\u{1FAA3}'], [/^(?:lamp|light ?bulb|bulb)/, '\u{1F4A1}'], [/^(?:mirror|window)/, '\u{1FA9E}'], [/^(?:book|diary)/, '\u{1F4D6}'], [/^(?:notebook|magazine)/, '\u{1F4D3}'], [/^(?:banknote|cash|money|dollar)/, '\u{1F4B5}'], [/^(?:letter|receipt|ticket)/, '\u2709\uFE0F'], [/^coin|^penny|^quarter/, '\u{1FA99}'], [/^key/, '\u{1F511}'], [/^pen$|^marker/, '\u{1F58A}\uFE0F'], [/^pencil/, '\u270F\uFE0F'], [/card$/, '\u{1F4B3}'], [/^(?:backpack|school bag)/, '\u{1F392}'], [/^(?:bag|handbag)/, '\u{1F45C}'], [/^suitcase/, '\u{1F9F3}'], [/bottle/, '\u{1F37E}'], [/can$/, '\u{1F96B}'], [/^(?:mug|cup)/, '\u2615'], [/^(?:knife|fork|spoon)/, '\u{1F374}'], [/^scissors/, '\u2702\uFE0F'], [/^hammer/, '\u{1F528}'],
  [/^(?:t-?shirt|shirt)/, '\u{1F455}'], [/^jeans/, '\u{1F456}'], [/^dress/, '\u{1F457}'], [/^(?:jacket|coat|hoodie)/, '\u{1F9E5}'], [/^sock/, '\u{1F9E6}'], [/^(?:shoe|trainer|sneaker|nike)/, '\u{1F45F}'], [/^boots/, '\u{1F97E}'], [/^(?:hat|cap)/, '\u{1F9E2}'], [/^helmet/, '\u{1FA96}'], [/glasses$/, '\u{1F576}\uFE0F'], [/^(?:ring|jewel|necklace)/, '\u{1F48D}'], [/^(?:football|soccer)/, '\u26BD'], [/^basketball/, '\u{1F3C0}'], [/^volleyball|^beach ball|^ball/, '\u{1F3D0}'], [/^tennis/, '\u{1F3BE}'], [/^baseball/, '\u26BE'], [/balloon/, '\u{1F388}'], [/^frisbee/, '\u{1F94F}'], [/^skateboard/, '\u{1F6F9}'], [/^(?:toy|teddy|plush)/, '\u{1F9F8}'], [/^guitar/, '\u{1F3B8}'], [/^violin/, '\u{1F3BB}'],
  [/^banana/, '\u{1F34C}'], [/^apple/, '\u{1F34E}'], [/^orange/, '\u{1F34A}'], [/^lemon/, '\u{1F34B}'], [/^pear/, '\u{1F350}'], [/^peach/, '\u{1F351}'], [/^tomato/, '\u{1F345}'], [/^potato/, '\u{1F954}'], [/^onion/, '\u{1F9C5}'], [/^carrot/, '\u{1F955}'], [/^watermelon/, '\u{1F349}'], [/^pumpkin/, '\u{1F383}'], [/^pineapple/, '\u{1F34D}'], [/^coconut/, '\u{1F965}'], [/^grape/, '\u{1F347}'], [/^strawberry/, '\u{1F353}'], [/^cherry/, '\u{1F352}'], [/^blueberry|^berry/, '\u{1FAD0}'], [/^(?:bread|toast)/, '\u{1F35E}'], [/^(?:cake|muffin)/, '\u{1F370}'], [/^(?:cookie|biscuit)/, '\u{1F36A}'], [/^croissant/, '\u{1F950}'], [/^pizza/, '\u{1F355}'], [/burger/, '\u{1F354}'], [/^hot dog/, '\u{1F32D}'], [/^taco/, '\u{1F32E}'], [/^sandwich/, '\u{1F96A}'], [/^(?:fries|chips)/, '\u{1F35F}'], [/^cheese/, '\u{1F9C0}'], [/^butter$/, '\u{1F9C8}'], [/^(?:meat|steak|beef)/, '\u{1F969}'], [/^chicken/, '\u{1F357}'], [/^fish/, '\u{1F41F}'], [/^chocolate/, '\u{1F36B}'], [/^(?:candy|sweets)/, '\u{1F36C}'], [/^ice/, '\u{1F366}'], [/^egg/, '\u{1F95A}'], [/^popcorn/, '\u{1F37F}'],
  [/^(?:person|human|man|adult|myself|me|you|people|body)$/, '\u{1F9CD}'], [/^woman/, '\u{1F9CD}\u200D\u2640\uFE0F'], [/^(?:child|kid|toddler)/, '\u{1F9D2}'], [/^baby/, '\u{1F476}'], [/^(?:dog|puppy)/, '\u{1F415}'], [/^(?:cat|kitten)/, '\u{1F408}'], [/^rabbit/, '\u{1F407}'], [/^(?:bird|sparrow|pigeon|robin)/, '\u{1F426}'], [/^parrot/, '\u{1F99C}'], [/^(?:mouse|rat)/, '\u{1F401}'], [/^hamster/, '\u{1F439}'], [/^elephant/, '\u{1F418}'], [/^horse/, '\u{1F40E}'], [/^cow/, '\u{1F404}'], [/^ant$/, '\u{1F41C}'], [/^bee/, '\u{1F41D}'], [/^spider$/, '\u{1F577}\uFE0F'], [/^butterfly/, '\u{1F98B}'], [/^ladybird/, '\u{1F41E}'], [/^snake/, '\u{1F40D}'], [/^turtle/, '\u{1F422}'], [/^frog/, '\u{1F438}'], [/^snail/, '\u{1F40C}'], [/^(?:soap|bar of)/, '\u{1F9FC}'], [/^sponge/, '\u{1F9FD}'], [/^toothbrush/, '\u{1FAA5}'], [/^door/, '\u{1F6AA}'], [/^(?:tyre|tire)/, '\u{1F6DE}'],
];
const ease = (t: number) => t * t;
const LIQUID: ReadonlyArray<readonly [RegExp, string]> = [[/milk|paint|glue/i, '236,234,230'], [/coffee|tea|cola|coke|soy|engine|motor/i, '92,52,26'], [/blood|wine|ketchup/i, '150,24,34'], [/honey|syrup|beer|olive|oil|whisk|petrol|gasoline|diesel/i, '214,156,48'], [/juice/i, '240,160,50'], [/mercury/i, '196,202,212'], [/bromine/i, '140,46,20'], [/lava/i, '255,98,26'], [/ink/i, '30,40,110'], [/copper sulfate/i, '40,130,220']];
const HEAP: ReadonlyArray<readonly [RegExp, string]> = [[/sand|sawdust|rice/i, '214,184,124'], [/soil|dirt|coffee|cocoa|cinnamon|tobacco/i, '110,76,48'], [/charcoal|coal|graphite|soot|pepper/i, '72,70,74'], [/rust|brick/i, '168,84,44'], [/sulfur/i, '232,212,72'], [/copper sulfate/i, '60,130,220'], [/permanganate/i, '90,20,96'], [/ash|cement|gravel|dust/i, '150,150,154'], [/gold/i, '226,182,60'], [/pollen|curry/i, '236,196,60']];
const tint = (all: ReadonlyArray<readonly [RegExp, string]>, name: string, usual: string) => all.find(([form]) => form.test(name))?.[1] ?? usual;

export function drawYard(on: CanvasRenderingContext2D, room: Room, yard: Yard, time: number, still: boolean): void {
  const [left, top, wide, high] = room;
  const { profile: it, how, report, part } = yard;
  const ground = top + high;
  const speed = how.wind / 3.6;
  on.save();
  on.beginPath(); on.rect(left, top - high * 0.06, wide, high * 1.06 + 30); on.clip();
  drawSky(on, room, how, time, still);
  const middle = left + wide * 0.46;
  const clock = still ? 0 : time;

  if (it.kind === 'liquid') {
    const colour = tint(LIQUID, it.name, '120,170,224');
    const frozen = report.does === 'freezes';
    const full = Math.min(wide * 0.34, wide * (0.1 + 0.05 * Math.log10(1 + how.amount)));
    const now = report.does === 'washes' ? 1 + part * 0.5 : Math.sqrt(Math.max(0, 1 - part));
    const fade = report.does === 'washes' && it.mixes ? 1 - part * 0.85 : 1;
    if (it.leaves !== undefined && part > 0.1 && report.does !== 'washes') { on.strokeStyle = `rgba(226,218,204,${0.6 * part})`; on.lineWidth = 3; on.beginPath(); on.ellipse(middle, ground - 4, full, full * 0.12, 0, 0, Math.PI * 2); on.stroke(); on.fillStyle = `rgba(226,218,204,${0.22 * part})`; on.fill(); }
    if (now > 0.02) {
      const [rx, ry] = [full * now, full * now * 0.12];
      const shade = on.createLinearGradient(0, ground - ry * 2, 0, ground + ry);
      shade.addColorStop(0, frozen ? 'rgba(232,242,255,0.95)' : `rgba(${colour},${0.95 * fade})`); shade.addColorStop(1, frozen ? 'rgba(150,186,226,0.9)' : `rgba(${colour},${0.5 * fade})`);
      on.fillStyle = shade; on.beginPath(); on.ellipse(middle, ground - 4, rx, ry, 0, 0, Math.PI * 2); on.fill();
      on.strokeStyle = 'rgba(255,255,255,0.35)'; on.lineWidth = 1; on.stroke();
      if (frozen) { on.strokeStyle = 'rgba(255,255,255,0.7)'; for (let i = 0; i < 7; i += 1) { const x = middle + (noise(i, 1) - 0.5) * rx * 1.5; on.beginPath(); on.moveTo(x, ground - 4 - ry * 0.6 * noise(i, 2)); on.lineTo(x + (noise(i, 3) - 0.5) * rx * 0.5, ground - 4 + ry * 0.6 * noise(i, 4)); on.stroke(); } }
      // Its vapour, and there is more of it the faster it goes.
      const many = report.does === 'washes' || frozen || report.ends === 0 ? 0 : report.does === 'boils' ? 60 : Math.round(Math.max(6, Math.min(44, 90_000 / Math.max(900, report.ends) + 8)));
      for (let i = 0; i < many; i += 1) {
        const up = (noise(i, 5) + clock * (0.1 + 0.12 * noise(i, 6))) % 1;
        const x = middle + (noise(i, 7) - 0.5) * rx * 1.7 + up * Math.min(wide * 0.5, speed * 13) + Math.sin(clock * 2 + i) * 5;
        on.fillStyle = `rgba(214,224,240,${0.24 * (1 - up)})`; on.beginPath(); on.arc(x, ground - 8 - up * high * 0.45, 3 + up * 11, 0, Math.PI * 2); on.fill();
      }
      if (report.does === 'boils') for (let i = 0; i < 26; i += 1) { const rise = (noise(i, 8) + clock * (0.8 + noise(i, 9))) % 1; on.strokeStyle = `rgba(255,255,255,${0.7 * (1 - rise)})`; on.beginPath(); on.arc(middle + (noise(i, 10) - 0.5) * rx * 1.6, ground - 4 - rise * 9, 1.5 + rise * 4, 0, Math.PI * 2); on.stroke(); }
    }
  } else if (it.kind === 'powder') {
    const colour = tint(HEAP, it.name, it.grain >= 2 ? '178,186,198' : '240,238,241');
    const gone = report.does === 'stays' ? 0 : report.does === 'washes' ? part * 0.75 : part;
    const reach = Math.min(wide * 0.2, wide * (0.06 + 0.03 * Math.log10(1 + how.amount)));
    const flat = report.does === 'melts' || report.does === 'washes' || report.does === 'dissolves';
    const size = Math.cbrt(Math.max(0, 1 - gone));
    if (flat && part > 0.02) { on.fillStyle = `rgba(${report.does === 'melts' ? colour : '130,170,214'},${0.45 * Math.min(1, part * 2)})`; on.beginPath(); on.ellipse(middle, ground - 4, reach * (0.8 + part), reach * 0.13 * (0.8 + part), 0, 0, Math.PI * 2); on.fill(); }
    const lump = it.grain >= 2;
    const many = lump ? 46 : 620;
    for (let i = 0; i < many; i += 1) {
      const t = noise(i, 1);
      const across = (noise(i, 2) + noise(i, 3) - 1) * reach * size * (1 + (report.does === 'melts' ? part * 0.6 : 0));
      const tall = reach * 0.62 * size * (1 - (report.does === 'melts' ? part * 0.8 : 0));
      const y = ground - 4 - Math.max(0, 1 - Math.abs(across) / Math.max(1, reach * size)) * tall * t;
      const r = lump ? reach * 0.085 * (0.7 + 0.6 * noise(i, 4)) : 1 + noise(i, 4) * 1.1;
      if (size < 0.06) break;
      on.fillStyle = `rgba(${colour},${0.62 + 0.38 * noise(i, 5)})`;
      on.beginPath(); on.arc(middle + across, y, r, 0, Math.PI * 2); on.fill();
    }
    if (report.does === 'blows' && part < 1) for (let i = 0; i < 90; i += 1) {
      const along = (noise(i, 6) + clock * (0.25 + speed / 30) * (0.6 + 0.8 * noise(i, 7))) % 1;
      const hop = Math.abs(Math.sin(along * Math.PI * (it.grain < 0.06 ? 1.2 : 5) + i)) * high * (it.grain < 0.06 ? 0.34 : 0.07);
      on.fillStyle = `rgba(${colour},${0.75 * (1 - along)})`; on.beginPath(); on.arc(middle + along * wide * 0.52, ground - 5 - hop, it.grain < 0.06 ? 0.9 : 1.4, 0, Math.PI * 2); on.fill();
    }
  } else if (it.kind === 'gas') {
    const up = floating(it, how);
    const r = Math.max(20, Math.min(high * 0.15, 15 * Math.cbrt(how.amount)));
    const liquid = report.does === 'freezes';
    // Let go from half way up, so that there is somewhere to go in either way.
    const from = report.does === 'rises' ? ground - r * 2.3 : report.does === 'sinks' ? top + high * 0.26 : top + high * 0.5;
    const room_ = report.does === 'rises' ? high * 1.15 : ground - r - from;
    const slope = Math.min(6, speed / Math.max(0.15, Math.abs(up.speed)));
    const t = liquid ? 0 : part;
    const fell = Math.min(1, t * 1.25);
    const y = liquid ? ground - r * 0.5 : report.does === 'rises' ? from - t * room_ : report.does === 'sinks' ? from + fell * room_ : from;
    const x = left + wide * 0.3 + Math.min(wide * 0.62, t * Math.min(wide * 1.1, Math.max(20, high * 0.4 * slope * (speed > 0.3 ? 1 : 0)))) + (still ? 0 : Math.sin(clock * 1.6) * 4);
    const size = liquid ? r * 0.35 : r;
    on.strokeStyle = 'rgba(220,214,218,0.6)'; on.lineWidth = 1.2;
    on.beginPath(); on.moveTo(x, y + size * 1.15); on.quadraticCurveTo(x - 8 - speed * 1.5, y + size * 1.9, x - 4 - Math.min(40, speed * 3), y + size * 2.7); if (!liquid) on.stroke();
    const skin = on.createRadialGradient(x - size * 0.35, y - size * 0.4, size * 0.08, x, y, size * 1.1);
    skin.addColorStop(0, '#ffb9c2'); skin.addColorStop(0.3, '#ee3350'); skin.addColorStop(1, '#7c0d1f');
    on.fillStyle = skin; on.beginPath(); on.ellipse(x, y, size * 0.92, size * 1.1, 0, 0, Math.PI * 2); on.fill();
    on.beginPath(); on.moveTo(x - 4, y + size * 1.18); on.lineTo(x + 4, y + size * 1.18); on.lineTo(x, y + size * 1.06); on.fill();
  } else {
    const look = LOOKS.find(([form]) => form.test(it.name.toLowerCase()))?.[1];
    const [w, h] = it.size;
    const big = Math.max(38, Math.min(high * 0.52, high * (0.17 + 0.11 * Math.log10(1 + Math.max(w, h) * 12))));
    const t = report.does === 'stays' ? 0 : ease(part);
    const lean = report.does === 'stays' && !still && how.wind > 15 ? Math.sin(clock * 5) * Math.min(0.03, how.wind / 6_000) : 0;
    const x = middle - wide * 0.14 + (report.does === 'tips' ? part * big * 0.35 : t * wide * 0.8);
    const y = ground - 2 - (report.does === 'flies' ? t * high * 0.75 + Math.sin(part * 14) * 12 * part : 0);
    const turn = report.does === 'tips' ? Math.min(1, part * 1.3) ** 2 * (Math.PI / 2) : report.does === 'flies' ? part * 7 : lean;
    on.save();
    on.translate(x, y);
    // Over its own edge when it falls, and about its middle when it flies.
    if (report.does === 'flies') { on.translate(0, -big / 2); on.rotate(turn); on.translate(0, big / 2); } else { on.translate(big * 0.4, 0); on.rotate(turn); on.translate(-big * 0.4, 0); }
    if (look !== undefined) { on.font = `${big}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`; on.textAlign = 'center'; on.textBaseline = 'alphabetic'; on.fillStyle = '#fff'; on.fillText(look, 0, -big * 0.13); }
    else {
      const ratio = Math.max(0.25, Math.min(4, w / h));
      const [bw, bh] = ratio >= 1 ? [big, big / ratio] : [big * ratio, big];
      const side = on.createLinearGradient(-bw / 2, 0, bw / 2, 0); side.addColorStop(0, '#8d2436'); side.addColorStop(0.5, '#c43a50'); side.addColorStop(1, '#611522');
      on.fillStyle = side; on.beginPath(); on.roundRect(-bw / 2, -bh, bw, bh, 7); on.fill();
      on.fillStyle = '#fff'; on.font = '600 13px Inter, system-ui, sans-serif'; on.textAlign = 'center'; on.fillText(it.name, 0, -bh / 2 + 5, Math.max(60, bw - 8));
    }
    on.restore();
  }
  on.restore();
}
