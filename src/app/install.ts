/** Some browsers can put the page on the home screen when a button is pressed. In others, only their own menu does that. */
interface Offer extends Event {
  prompt(): Promise<unknown>;
}

let offer: Offer | null = null;
let onChange = (): void => {};

// The browser says so once, and maybe before everything else here is ready.
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  offer = event as Offer;
  onChange();
});
addEventListener('appinstalled', () => {
  offer = null;
  onChange();
});

export const canInstall = (): boolean => offer !== null;

/** Calls back whenever the answer of `canInstall` may have changed. */
export function watchInstall(changed: () => void): void {
  onChange = changed;
}

/** Lets the browser ask. An offer is good for one question only. */
export async function install(): Promise<void> {
  const now = offer;
  offer = null;
  onChange();
  await now?.prompt();
}
