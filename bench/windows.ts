import type { Scenario } from './screens.ts';

/** Windows as they are on computers, from a small messenger to a whole screen. */
export const WINDOWS = [
  { width: 1280, height: 800, dpr: 1 },
  { width: 1440, height: 860, dpr: 2 },
  { width: 1920, height: 1040, dpr: 1 },
  { width: 420, height: 720, dpr: 1 },
  { width: 460, height: 800, dpr: 1.5 },
  { width: 1000, height: 940, dpr: 1.25 },
];
export const PHONES = [
  { width: 390, height: 844, dpr: 3 },
  { width: 412, height: 915, dpr: 2.625 },
];

const track = (width: number, ground: string, thumb: string, inset = 0, more = ''): string =>
  `#scroll{scrollbar-width:auto!important}#scroll::-webkit-scrollbar{display:block!important;width:${width}px;background:${ground}}#scroll::-webkit-scrollbar-thumb{background:${thumb};background-clip:content-box;border:${inset}px solid transparent;border-radius:${inset > 0 ? width : 0}px}${more}`;
/** Scroll bars as systems and programs draw them. */
export const LOOKS: Record<string, string> = {
  windows: track(17, '#f1f1f1', '#c1c1c1', 0, '#scroll::-webkit-scrollbar-button:single-button{display:block;height:17px;background:linear-gradient(135deg,#f1f1f1 40%,#505050 40% 60%,#f1f1f1 60%)}'),
  fluent: track(15, '#fcfcfc', '#8b8b8b', 4, '#scroll::-webkit-scrollbar-button:single-button{display:block;height:15px;background:#fcfcfc}'),
  mac: track(15, '#fafafa', '#c1c1c1', 3, '#scroll::-webkit-scrollbar-track{border-left:1px solid #e7e7e7}'),
  dark: track(14, '#1e1e1e', '#4f4f4f', 0),
  slim: track(8, 'transparent', 'rgba(0,0,0,.28)', 1),
  /** Above the content, and only as wide as a line. */
  overlay: '#bar{display:block!important;right:2px!important;width:7px!important;border-radius:4px!important;background:rgba(0,0,0,.5)!important}',
  phone: '#bar{display:block!important}',
  /** Nothing should be found on these. */
  none: '',
};

export const DARK: Scenario[] = ['chat-dark', 'code'];
/** These have more than one column, and make no sense in a narrow window. */
export const WIDE: Scenario[] = ['docs', 'split', 'files'];

/** The style of a scroll bar on a certain page. Where that is dark, a thumb that lets it through is light. */
export function styleOf(scenario: Scenario, look: string): string {
  return DARK.includes(scenario) ? LOOKS[look].replace('rgba(0,0,0,', 'rgba(255,255,255,') : LOOKS[look];
}
