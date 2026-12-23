import type { PageText } from './pages.ts';

export const en: PageText = {
  title: 'Dachshot · Join screenshots into one long image, free and online',
  description: 'Turns overlapping screenshots, a screen recording or any window that you scroll through into one long image, right in your browser. Free, no watermark, and nothing is uploaded.',
  promise: 'Free and open source. Nothing is uploaded.',
  how: 'How it works',
  steps: [
    ['Take screenshots while you scroll', 'Let about a quarter of the last screenshot show again in the next one. A screen recording works as well. On a computer, you only have to scroll: Dachshot captures the window.'],
    ['Add them all at once', 'The order does not matter. Dachshot works it out, joins what fits, and keeps only one of the bars that repeat.'],
    ['Cut, hide and save', 'Take out what nobody needs to see, hide names and profile pictures with one tap, and save a PNG, JPEG or PDF.'],
  ],
  questions: 'Questions and answers',
  answers: [
    ['How do I take a long screenshot on an iPhone?', 'An iPhone captures a whole page only in a few apps, such as Safari. For chats and most other apps, take several screenshots that overlap, or record the screen while you scroll, and add them here.'],
    ['How do I take a scrolling screenshot on Windows or a Mac?', 'Press “Capture a window”, choose the window and scroll through it. That works for every program, because the browser shows Dachshot the window as it would in a video call. What it sees never leaves your computer. If a part went by too fast, capture just that part again.'],
    ['Are my pictures uploaded?', 'No. Everything happens on your device. This page is not allowed to connect to any server, so it could not send them even by mistake. Switch to flight mode and try it.'],
    ['Is my work lost when the phone closes the page?', 'No. As long as the tab is there, you can go on where you stopped, even if the phone has put the page away in the meantime. The copy is encrypted, stays on your device, and goes when the tab does.'],
    ['Does it cost anything?', 'No. There are no ads, no accounts, no watermarks and no limit on the number of screenshots. The source code is open to everybody.'],
    ['What if I missed a part?', 'You see a gap at that spot, and the saved picture shows it too. Where Dachshot is not certain, it asks you to take a look.'],
    ['Can it hide names in a chat?', 'Yes. One button hides all profile pictures and names, and the title of the chat. It works for comments on the web as well, but misses more of them. Tap anything else, and everything identical is hidden with it. Please look through the result before you share it.'],
    ['Does it work for wide tables and calendars?', 'Yes. Swipe to the side while you take the screenshots, and they are joined from left to right. Pictures that have nothing in common can be put side by side, too.'],
    ['Can I cut the screenshots out by hand on a computer?', 'Yes. It does not matter if the rectangle is a little wider or further to the left every time. Dachshot lines the pictures up and keeps what all of them show. Only the zoom has to stay the same.'],
    ['Why is a long picture blurry in a messenger?', 'Many messengers shrink tall pictures. Send a PDF instead, or save the result as several pictures.'],
    ['Can I photograph a whole web page from the terminal?', 'Yes. Dachshot is also a command for Node. It opens the page in your Chrome, scrolls to the end, even if only a chat inside of the page scrolls, and saves one long picture. It does the same with Android apps, and shows AI agents the whole page. You find it at github.com/cynkai/dachshot.'],
    ['Where does it work?', 'On an iPhone or iPad with iOS 16.4 or newer, on Android phones, and on computers with an up-to-date browser. Add it to your home screen, and it works without internet too. On Android, you can then share screenshots to it right from your gallery.'],
  ],
};
