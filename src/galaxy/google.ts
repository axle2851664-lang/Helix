/**
 * Google's services, and where each one is.
 *
 * A list and not a connection: opening one goes to it in the person's own
 * Chrome, where they are signed in already. Nothing here asks Google anything.
 */
export interface GoogleService {
  readonly name: string;
  readonly url: string;
  readonly group: string;
  readonly colour: string;
  readonly what: string;
}

const [BLUE, RED, YELLOW, GREEN] = ['#4285f4', '#ea4335', '#fbbc04', '#34a853'];

const GROUPS: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string, string, string]>]> = [
  ['Mail and people', [
    ['Gmail', 'https://mail.google.com/', RED, 'Your email.'],
    ['Contacts', 'https://contacts.google.com/', BLUE, 'People, their numbers and addresses.'],
    ['Chat', 'https://chat.google.com/', GREEN, 'Messages.'],
    ['Meet', 'https://meet.google.com/', GREEN, 'Video calls.'],
    ['Voice', 'https://voice.google.com/', GREEN, 'A phone number, calls and texts.'],
    ['Groups', 'https://groups.google.com/', BLUE, 'Mailing lists.'],
  ]],
  ['Work and files', [
    ['Drive', 'https://drive.google.com/', YELLOW, 'Your files in the cloud.'],
    ['Docs', 'https://docs.google.com/document/', BLUE, 'Documents.'],
    ['Sheets', 'https://docs.google.com/spreadsheets/', GREEN, 'Spreadsheets.'],
    ['Slides', 'https://docs.google.com/presentation/', YELLOW, 'Presentations.'],
    ['Forms', 'https://docs.google.com/forms/', '#a142f4', 'Surveys and quizzes.'],
    ['Vids', 'https://docs.google.com/videos/', '#a142f4', 'Making videos.'],
    ['Drawings', 'https://docs.google.com/drawings/', RED, 'Diagrams.'],
    ['Sites', 'https://sites.google.com/', BLUE, 'Simple websites.'],
    ['Classroom', 'https://classroom.google.com/', GREEN, 'Classes and homework.'],
  ]],
  ['Plans and notes', [
    ['Calendar', 'https://calendar.google.com/', BLUE, 'Your calendar.'],
    ['Tasks', 'https://tasks.google.com/', BLUE, 'To-do lists.'],
    ['Keep', 'https://keep.google.com/', YELLOW, 'Quick notes.'],
    ['Alerts', 'https://www.google.com/alerts', RED, 'Email when something new is written on a subject.'],
  ]],
  ['Watch, listen, read', [
    ['YouTube', 'https://www.youtube.com/', RED, 'Videos.'],
    ['YouTube Music', 'https://music.youtube.com/', RED, 'Music.'],
    ['YouTube TV', 'https://tv.youtube.com/', RED, 'Live television.'],
    ['YouTube Studio', 'https://studio.youtube.com/', RED, 'Your own channel.'],
    ['Google TV', 'https://tv.google.com/', BLUE, 'Films and series.'],
    ['Play', 'https://play.google.com/', GREEN, 'Apps, games and films.'],
    ['Play Books', 'https://play.google.com/books', BLUE, 'Books you own.'],
    ['Photos', 'https://photos.google.com/', YELLOW, 'Your pictures.'],
    ['Arts and Culture', 'https://artsandculture.google.com/', BLUE, 'Museums and art.'],
  ]],
  ['Search and learn', [
    ['Search', 'https://www.google.com/', BLUE, 'The web.'],
    ['Images', 'https://images.google.com/', RED, 'Pictures on the web.'],
    ['News', 'https://news.google.com/', BLUE, 'Headlines.'],
    ['Translate', 'https://translate.google.com/', BLUE, 'Other languages.'],
    ['Scholar', 'https://scholar.google.com/', BLUE, 'Papers and studies.'],
    ['Books', 'https://books.google.com/', BLUE, 'Inside books.'],
    ['Trends', 'https://trends.google.com/', BLUE, 'What people are searching for.'],
    ['Finance', 'https://www.google.com/finance/', GREEN, 'Shares and money.'],
  ]],
  ['Out and about', [
    ['Maps', 'https://www.google.com/maps', GREEN, 'Where things are.'],
    ['Earth', 'https://earth.google.com/web/', BLUE, 'The world from above.'],
    ['Travel', 'https://www.google.com/travel/', BLUE, 'Trips and hotels.'],
    ['Flights', 'https://www.google.com/travel/flights', BLUE, 'Air fares.'],
    ['Shopping', 'https://shopping.google.com/', YELLOW, 'Prices in shops.'],
    ['Wallet', 'https://wallet.google.com/', BLUE, 'Passes and cards.'],
  ]],
  ['AI', [
    ['Gemini', 'https://gemini.google.com/', '#8ab4f8', "Google's assistant."],
    ['NotebookLM', 'https://notebooklm.google.com/', '#c58af9', 'Questions about your own documents.'],
    ['AI Studio', 'https://aistudio.google.com/', '#8ab4f8', 'Trying out models.'],
    ['Colab', 'https://colab.research.google.com/', YELLOW, 'Code notebooks.'],
  ]],
  ['Account and devices', [
    ['Google Account', 'https://myaccount.google.com/', BLUE, 'Your details, security and privacy.'],
    ['My Activity', 'https://myactivity.google.com/', RED, 'What Google has kept of what you did.'],
    ['Google One', 'https://one.google.com/', BLUE, 'Storage.'],
    ['Home', 'https://home.google.com/', YELLOW, 'Lights, speakers and cameras.'],
    ['Find Hub', 'https://www.google.com/android/find/', GREEN, 'Where your phone is.'],
    ['Takeout', 'https://takeout.google.com/', BLUE, 'A copy of everything Google has of yours.'],
    ['Chrome Web Store', 'https://chromewebstore.google.com/', BLUE, 'Things to add to Chrome.'],
    ['Google Store', 'https://store.google.com/', BLUE, 'Phones and speakers.'],
  ]],
  ['For business and building', [
    ['Business Profile', 'https://business.google.com/', BLUE, 'Your business on Maps and Search.'],
    ['Ads', 'https://ads.google.com/', BLUE, 'Advertising.'],
    ['Analytics', 'https://analytics.google.com/', YELLOW, 'Who visits your website.'],
    ['Search Console', 'https://search.google.com/search-console', BLUE, 'How your website does in Search.'],
    ['Cloud', 'https://console.cloud.google.com/', BLUE, 'Servers and databases.'],
    ['Firebase', 'https://console.firebase.google.com/', YELLOW, 'Behind apps.'],
    ['Blogger', 'https://www.blogger.com/', YELLOW, 'Blogs.'],
    ['Fonts', 'https://fonts.google.com/', BLUE, 'Lettering.'],
  ]],
];

export const GOOGLE_SERVICES: readonly GoogleService[] = GROUPS.flatMap(([group, list]) => list.map(([name, url, colour, what]) => ({ name, url, colour, what, group })));

export const hostOf = (url: string): string | null => {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'http:' || protocol === 'https:' ? hostname.toLowerCase().replace(/^www\./, '') : null;
  } catch {
    return null;
  }
};

const shared = (host: string | null) => GOOGLE_SERVICES.filter((service) => hostOf(service.url) === host).length > 1;

/**
 * The host that is this service and no other, for saying how often it is used.
 * Docs, Sheets and Slides are all one host, and Google itself is many things.
 */
export function ownHost(service: GoogleService): string | null {
  const host = hostOf(service.url);
  return host === null || shared(host) ? null : host;
}
export const GOOGLE_HOSTS: readonly string[] = [...new Set(GOOGLE_SERVICES.flatMap((service) => hostOf(service.url) ?? []))];
