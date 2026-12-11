# point-here

Claude에게 UI를 설명할 때 "이 부분", "저기 위에", "왼쪽 밑에" 대신 **화면에 직접 표시**하게 해 주는 Claude Code 스킬입니다.

[English](#english)

![표시 화면](docs/screenshot.png)

## 무엇을 하나요

Claude가 화면을 캡처해 띄워 주면, 글을 쓰면서 마우스나 손가락으로 화면에 표시합니다.

- **대충 그려도 도형으로 정리됩니다.** 사각형처럼 그리면 사각형, 동그랗게 그리면 원, 곧게 그으면 화살표가 됩니다.
- **클릭이나 탭 한 번이면 요소가 통째로 선택됩니다.** 사각형이 어떤 요소와 거의 겹치면 그 요소 테두리에 붙습니다.
- **글과 표시의 순서가 유지됩니다.** 표시할 때마다 입력창의 커서 위치에 ①②③이 들어갑니다. "① 을 ② 아래로 옮기고 색은 ③ 과 맞춰줘"처럼 쓸 수 있습니다.
- **Claude는 그림이 아니라 요소를 받습니다.** 번호마다 좌표와 함께 그 아래 요소의 셀렉터와 텍스트가 전달됩니다. React, Vue, Svelte 개발 모드에서는 컴포넌트 이름과 소스 파일 위치도 전달됩니다.
- **터치 지원.** 한 손가락은 표시, 두 손가락은 이동과 확대입니다.

## 설치

### 플러그인으로 설치

Claude Code에서 아래 두 줄을 실행합니다.

```
/plugin marketplace add rnpv119-alt/point-here
/plugin install point-here@point-here
```

### 직접 복사

`plugins/point-here/skills/point-here` 폴더를 아래 위치 중 하나에 복사합니다.

- 내 컴퓨터 전체에서 사용: `~/.claude/skills/point-here/`
- 특정 프로젝트에서 사용 (클라우드 세션 포함): 프로젝트의 `.claude/skills/point-here/`

### 필요한 것

- Node.js 18 이상
- 실제 페이지를 캡처하려면 [Playwright](https://playwright.dev) (`npm i -D playwright`). 없으면 스크린샷 파일을 넘기는 방식으로 동작하며, 이때는 요소 정보 없이 좌표만 전달됩니다.

## 사용

대화 중에 `/point-here`라고 하거나 "화면에 표시할게"처럼 말하면 됩니다.

| 환경 | 화면이 뜨는 곳 | 보낸 뒤 |
|---|---|---|
| 내 컴퓨터 (터미널, 데스크톱 앱) | 브라우저가 자동으로 열립니다. 같은 와이파이의 폰으로도 열 수 있습니다. | Claude가 바로 받습니다. |
| 클라우드 세션, 모바일 앱 | 비공개 아티팩트 링크로 열립니다. | **적용하기**를 누르면 Claude가 알아서 읽어 갑니다. 화면을 열어 두면 고친 화면으로 바뀌어 그 자리에서 다음 표시를 이어갈 수 있습니다. |

## 직접 실행해 보기

스킬 폴더에서 스크립트를 직접 돌려 볼 수 있습니다.

```bash
cd plugins/point-here/skills/point-here
node scripts/prepare.js --html assets/demo.html --viewport mobile   # 세션 폴더 경로를 출력
node scripts/serve.js <출력된 dir>                                  # 브라우저가 열리고, 보내기를 누르면 결과 출력
node scripts/selftest.js                                            # 전체 흐름 자동 테스트 (Playwright 필요)
```

## 알아 둘 점

- 표시는 한 번에 50개까지입니다.
- 클라우드·모바일에서는 보내기를 여러 번 한 뒤 **적용하기**로 한꺼번에 넘길 수 있고, **내역** 버튼으로 보낸 내용을 다시 볼 수 있습니다.
- 표시 화면은 스스로 닫히지 않습니다. 다 끝나면 앱의 ✕ 로 닫습니다.
- 한글 입력기로 글자를 조합하는 도중에 표시하는 경우는 실제 기기에서 충분히 검증되지 않았습니다. 문제가 있으면 이슈로 알려 주세요.
- 캡처한 화면과 표시 내용은 내 컴퓨터의 임시 폴더, 또는 본인만 볼 수 있는 비공개 아티팩트에 저장됩니다.

## 라이선스

[MIT](LICENSE)

---

## English

A Claude Code skill that lets you **point at the screen** instead of describing it with "this part" or "up there on the left".

Claude captures the screen and opens it; you mark it with a mouse or finger while you type.

- **Rough strokes become clean shapes.** A wobbly box becomes a rectangle, a loop becomes an ellipse, a straight stroke becomes an arrow.
- **One click or tap selects a whole element.** A box that nearly matches an element snaps to its edges.
- **Marks keep their place in your sentence.** Each mark drops ①②③ at the cursor, so you can write "move ① below ② and match the color of ③".
- **Claude receives elements, not just a picture.** Each number comes with coordinates plus the selector and text of the element under it. In React, Vue and Svelte dev builds it also includes the component name and source location.
- **Touch works.** One finger marks, two fingers pan and zoom.

### Install

As a plugin:

```
/plugin marketplace add rnpv119-alt/point-here
/plugin install point-here@point-here
```

Or copy `plugins/point-here/skills/point-here` to `~/.claude/skills/point-here/` (all projects) or to a project's `.claude/skills/point-here/` (that project, including cloud sessions).

Requires Node.js 18+. Capturing a live page needs [Playwright](https://playwright.dev); without it you can pass a screenshot file, and marks come back as coordinates only.

### Use

Say `/point-here` or "let me show you on the screen".

| Where | The screen opens | After you press Send |
|---|---|---|
| Your computer (terminal, desktop app) | In your browser; a phone on the same Wi-Fi can open it too | Claude receives it right away |
| Cloud session, mobile app | As a private artifact link | Press **Apply** and Claude picks it up by itself. Keep the page open and it switches to the updated screen for the next round |

### Notes

- Up to 50 marks at a time.
- In cloud and mobile sessions you can Send several times and hand them over together with **Apply**; **History** lists what you sent.
- The marking screen cannot close itself. Close it with the app's own ✕ when you are done.
- Marking while an IME is mid-composition (Korean, Japanese, Chinese) has not been verified on real devices. Please open an issue if a number lands in the wrong place.
- Captures and marks stay in a temp folder on your machine, or in a private artifact only you can open.

### License

[MIT](LICENSE)
