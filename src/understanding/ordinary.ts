/**
 * Words that mean themselves.
 *
 * Mending what was misheard turned them into something Victor can do, because
 * they are a letter or two from it: "water" was read as "watch" and started the
 * stopwatch, "train" as "trash" and "remain" as "remind". Found by putting the
 * six thousand commonest words of English through the mending and keeping those
 * that came out as a different word. An ending is still mended: "opened" is "open".
 */
export const ORDINARY: ReadonlySet<string> = new Set(`
above accept acres across against aging album albums alert alerts angry appeal appear appendix apple apply area areas arena armed award aware bank
banks beef beer began behind being berlin bingo brad brain break breaks breath bridge brief broad camel cancer candy cards cargo carol cheap cheat
chest chuck class clause clean cleaner clearly click clock clone closely coast coins color comply const cord corps could counties country county court
courts cream creative creator currency currently dawn debate delta deluxe diego discuss dodge donate dose doubt downloaded downloads drama drawn drink
driven ease easier edit exactly exist exists expect expert experts explore extract fiber fields film films filter filters final finder finds finest
fire firms fixed force forced forces ford forest forgot form format formed former forms fort forth forum four frame fred fresh fund gave given gonna
goto hand hands harder harm harry hate hats haven held hidden hire holdem holder holds holy honda hood hosts hotel informational joint journey knew
known label labor lakes lamp lamps lang larger laser latest latex latin laugh lawyer layer layers lead least light limit lisa listen literary loaded
loads loan locator lock lodge logos lookup loop loose lord losing lounge loved loving lung machinery magic mail mainly making male maple margin maria
marine mario marked market marks martin mason matching maybe memorial mike mile miles mill mills model modem modes money monitors monster moore motel
motor mouse movie movies needed needs never newly noble noise north notice notices novel opera passed passes paste pill poll portal pulse racing radio
rail raise raising ranging ranking rapid rating ratio reach reader reading reads ready real really recent recorded recorder recording records recover
reduce reed refer refine reform refund regard regime relay remain remained remains remote removal repeat report rescue resolve resort respect rest
restore result retail ride rider ridge road sacred safe salad sale salem sales sandy sauce script seat seats seeds seek seeks seem seems seen sense
sent sept serve setup seven shadow shock shoe shoes shoot shops shore short shot shots shown sick silent since slow snow stack staff stamp stand star
stars stats stay steel step steps stereo steve stewart stock stocks stone stones stood storage stories storm story strap strip stroke stuart stuck
study suspect table taken tale tales talked talks tall tape tapes tasks taste taxes thai than thank theatre theft theme themes theory thereof thesis
they thick thin thinks threat threats throat thus tiger till timely tire tired title todd tools trace track trade trail train trans trust truth victim
victoria victory video visitor wage wales walked walker wanna water wave waves went while white width winds wisdom wish within written wrong young
yours youth
news died fill hole holes maine filled killed shower rear seed seeds cole latter closer outer eggs driver counter react reacts reaction reactions compare compares comparison molten metals mercury
times timed timing thing count counts counted counting counter counters matter matters master wash washed washing match lab laps lapse lamb loading loads page pages wind winds winding wider weathered whether leather feather
`.trim().split(/\s+/));
