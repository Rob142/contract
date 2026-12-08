# Freelance Hub Figma 목업 및 UI Flow 프로토타입

서버에 Figma를 설치하지 않고, 사용자 맥의 Figma Desktop에서 바로 전체 목업과 프로토타입을 생성하도록 만든 패키지다.

## 구성 파일

- `figma-plugin/` (`manifest.json`, `ui.html`, `code.js`): 맥의 Figma Desktop에 바로 불러오는 로컬 플러그인
- `freelance-hub-figma-plugin.zip`: 맥으로 복사하기 쉽게 묶은 압축 파일
- `preview/index.html`: 브라우저에서 바로 클릭해 확인하는 인터랙티브 UI Flow 프로토타입
- `spec/`: 27개 뷰(35개 화면), 30개 오버레이, 디자인 토큰의 단일 원본 정의
- `scripts/`: 플러그인 생성(`build-figma-plugin.mjs`), HTML 생성(`build-html-preview.mjs`), 자동 검증(`verify.mjs`)

포트폴리오 목업의 공개 카드에는 카드마다 업로드한 사진 파일이 최소 5장이라는 규칙을 반영했다. 비공개 초안은 3장 예시로 두고, 부족한 사진을 프로젝트에 추가하는 안내를 보여 준다. 공개 페이지의 사진 칸과 파일명은 화면 검수용 예시다.

## 맥 Figma Desktop에서 3단계로 실행하기

1. `freelance-hub-figma-plugin.zip`을 맥으로 복사하고 압축을 푼다.
   ```bash
   scp jetlags@192.168.0.150:/home/jetlags/AIchumdan/mockups/figma-freelance-hub/freelance-hub-figma-plugin.zip ~/Downloads/
   unzip ~/Downloads/freelance-hub-figma-plugin.zip -d ~/Downloads/
   ```
2. 맥에서 Figma Desktop을 열고 새 Design 파일을 만든다.
3. 상단 메뉴 `Plugins` > `Development` > `Import plugin from manifest...`에서 `~/Downloads/freelance-hub-figma-plugin/manifest.json`을 선택한 뒤 플러그인을 실행하고 **전체 6페이지 + 프로토타입 한 번에 생성**을 누른다.

## 다시 생성 및 검증

```bash
cd mockups/figma-freelance-hub
node scripts/build-figma-plugin.mjs
node scripts/build-html-preview.mjs
node scripts/verify.mjs
```
