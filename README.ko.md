<a href="https://cynkai.github.io/dachshot/ko/"><img src="docs/ko/hero.svg" alt="명령 한 줄이 대화 화면을 여섯 장 찍습니다. 한 장 찍을 때마다 닥스훈트가 길어지고, 마지막에는 대화 전체가 담긴 긴 사진 한 장을 안고 있습니다. 같은 페이지를 보통의 전체 페이지 캡처로 찍으면 한 화면에서 끝납니다" width="900"></a>

# Dachshot

**스크롤되는 것은 무엇이든 긴 사진 한 장으로.** 웹페이지는 안쪽의 대화만 따로 스크롤되어도 됩니다. 안드로이드 앱, 컴퓨터의 창, 순서 없이 쌓인 스크린샷 여러 장도 됩니다.

**[브라우저에서 열기](https://cynkai.github.io/dachshot/ko/)** · [터미널](#터미널에서) · [AI 에이전트](#ai-에이전트에게) · [코드](#코드에서) · [English](README.md)

무료이고, 의존성이 없고, 아무것도 올리지 않습니다.

## 터미널에서

```sh
npm install -g --allow-remote=all https://github.com/cynkai/dachshot/releases/latest/download/dachshot.tgz
```

```sh
dachshot https://cynkai.github.io/dachshot/demo/   # 위 그림에 나온 페이지
dachshot localhost:3000 --phone --dark             # 만드는 중인 페이지를 휴대폰, 다크 모드로
dachshot android                                   # 안드로이드 앱을 끝까지
dachshot ~/Desktop/shots -o chat.pdf               # 겹치는 스크린샷. 순서는 상관없습니다
```

웹페이지는 이미 설치된 Chrome, Edge, Brave로 열고, 창은 뜨지 않습니다. `dachshot android`는 휴대폰이나 에뮬레이터에 열려 있는 앱을 스크롤하며 찍고, `adb`가 필요합니다. JPEG, A4 용지, 쿠키, 배너 빼기 같은 나머지는 `dachshot --help`에 있습니다.

<sub>Node 22 이상이 필요합니다. npm 12는 허락해야만 주소에서 설치합니다. npm 11은 `--allow-remote`를 모른다고 경고할 수 있지만 설치는 됩니다.</sub>

## 보통의 전체 페이지 캡처가 놓치는 것

페이지가 아니라 그 안의 일부만 스크롤되는 곳이 많습니다. 보이는 줄만 그리는 목록도 있고, 끝에 다가가야 더 불러오는 목록도 있습니다. 번호를 매긴 줄 60개를 여러 가지 페이지에 넣고, 사진에 몇 줄이 나왔는지 세었습니다.

| | Playwright `fullPage: true` | Dachshot |
|---|---|---|
| 평범한 페이지 | 60 | 60 |
| 페이지 안에서 스크롤되는 대화 | 11 | **60** |
| 위로 올리면 이전 메시지를 더 불러오는 대화 | 11 | **60** |
| 네이버 블로그처럼 프레임 안에 있는 페이지 | 12 | **60** |
| 쿠키 동의 창이 스크롤을 막은 페이지 | 13 | **60** |
| 보이는 줄만 그리는 긴 목록 | 11 | **60** |
| 끝에 다가가면 더 불러오는 피드 | 20 | **60** |
| 다가가면 서서히 나타나는 줄 | 13 | **60** |
| Next.js의 `<Image>`처럼 다가가면 불러오는 큰 그림. 줄마다 한 장 | 16 | **60** |

Dachshot은 사람처럼 스크롤하면서 아직 오는 중인 것을 기다립니다. 화면에 붙어 다니는 머리글, 메뉴, 배너는 한 번만 나오고, 앱 옆에 있는 메뉴도 그렇습니다. 직접 세어 볼 수 있습니다: [`node bench/whole.ts`](bench/whole.ts)

## AI 에이전트에게

페이지를 만드는 에이전트는 그 페이지의 첫 화면만 보는 일이 많습니다. 긴 사진을 그냥 주어도 소용이 없습니다. 모델이 보기 전에 줄어들어서 글자를 읽을 수 없게 됩니다. Claude는 2,576픽셀부터 그렇습니다. 그래서 Dachshot은 줄어들지 않을 만큼만 길게, 글줄 사이에서 사진을 나눌 수 있습니다.

```sh
npx skills add cynkai/dachshot
```

[스킬](skills/dachshot/SKILL.md)이 Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot 등에 들어갑니다. 이제 "페이지 전체를 봐 줘"라고 말하면 됩니다. 빠진 곳이 있으면 어디인지도 에이전트에게 알려 줍니다.

## 코드에서

```js
import { capturePage, stitch } from 'dachshot';

// Playwright나 Puppeteer로 열어 둔 페이지를 지금 모습 그대로
const long = await capturePage(page);
await writeFile('page.png', await long.png());

// 어디에서 온 스크린샷이든
const chat = await stitch(['2.png', '3.png', '1.png']);
console.log(chat.isCertain, chat.joins);
```

[쓸 수 있는 모든 것과 타입](npm/index.d.ts)이 한 파일에 있습니다. 화면을 찍고 스크롤할 수만 있으면 `capture()`로 무엇이든 길게 찍습니다.

## 브라우저에서

**[cynkai.github.io/dachshot/ko](https://cynkai.github.io/dachshot/ko/)**: 휴대폰에서도 되고, 설치할 것이 없습니다. 스크린샷이나 화면 녹화를 넣으세요. 컴퓨터에서는 *스크롤 캡처*를 누르고 아무 앱이나 스크롤하면 됩니다. Windows와 macOS에는 없는 기능입니다. 그다음 필요 없는 부분을 잘라 내고, 대화에 나온 사람을 한 번에 모두 가리고, PNG, JPEG, PDF로 저장하세요.

| 자르기 | 가리기 | 빈틈은 빈틈으로 | 저장 |
|---|---|---|---|
| <img src="docs/ko/cut.png" alt="대화를 가로지르는 점선 두 개와 가위 표시. 그 사이가 골라져 있고, 빼거나 여기만 남길 수 있습니다" width="200"> | <img src="docs/ko/hide.png" alt="대화 속 이름과 프로필 사진이 모두 모자이크로 가려졌고, 3명을 24곳에서 가렸다는 안내가 보입니다" width="200"> | <img src="docs/ko/gap.png" alt="대화 일부가 빠진 자리에 톱니 모양 선이 보입니다" width="200"> | <img src="docs/ko/save.png" alt="PNG, JPEG, PDF 가운데 고르는 화면. 아직 확인하지 않은 이음새가 1곳 있다고 알려 줍니다" width="200"> |

[할 수 있는 모든 것과 필요한 것](docs/ko/web.md)을 따로 적어 두었습니다. 아홉 가지 언어로 쓸 수 있습니다.

## 확실하지 않으면 말합니다

그럴듯하게 틀린 사진은 없는 것보다 나쁩니다. 그래서 다른 자리가 비슷하게라도 맞으면 확실하다고 하지 않고, 확인해 달라고 합니다. 개발에 쓰지 않은 시험 화면에는 스크린샷이 겹치는 곳이 1,548곳 있었습니다. 그중 1,525곳을 1~2픽셀 안으로 맞게 이었고, 나머지 가운데 확실하다고 한 곳은 **한 곳도 없습니다**.

[어떻게 쟀는지](docs/ko/reliability.md) · [작동 원리(영어)](docs/en/how-it-works.md)

## 못 하는 것

- 대신 로그인하기. 이미 열어 둔 페이지나 쿠키를 넘겨주세요.
- 로봇인지 확인하는 화면을 통과하기. 창 없는 브라우저를 모두 돌려보내는 사이트가 있고, 그럴 때는 알려 드립니다. 그 페이지를 직접 열고 [브라우저에서](https://cynkai.github.io/dachshot/ko/) 그 창을 캡처하세요.
- 한 페이지의 두 부분을 한꺼번에 스크롤하기. 가장 큰 부분을 찍고, `--scroller`로 다른 부분을 고를 수 있습니다.
- 터미널에서 iPhone 앱을 스크롤하기. iPhone에서 스크린샷이나 화면 녹화를 만들어 브라우저에서 이으세요.
- 모든 기기에서 된다고 장담하기. Linux와 macOS, Chromium과 Firefox와 WebKit, Android 15 에뮬레이터에서 시험했습니다. 실제 휴대폰은 아직 많이 써 보지 못했고 Windows는 써 보지 못했습니다. 잘못되면 [알려 주세요](https://github.com/cynkai/dachshot/issues/new/choose).

## 참여하기

버그 신고, 번역, 코드 모두 한국어나 영어로 환영합니다. 시작하는 방법은 [CONTRIBUTING.md](CONTRIBUTING.md)에 있습니다.

Dachshot 덕분에 스크롤을 덜 하셨다면, 별 하나가 다른 사람이 찾는 데 도움이 됩니다.

[MIT](LICENSE)
