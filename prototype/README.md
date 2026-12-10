# 프로토타입 관련 파일

프로토타입 게임은 Claude 아티팩트("Last Canopy 프로토타입")로 올라가 있고, 게임 소스 코드는 아직 이 저장소에 없다.

## touch-controls.js
휴대폰으로 테스트할 때 쓰는 화면 버튼 (모바일 출시용 아님).

- 터치 기기에서만 화면 아래에 버튼이 나타난다.
  - ◀ ▶ : ← → 키 (층 걷기, 낙하 조종). 누르고 있는 동안 계속 눌림
  - 행동 : Space 키 (탑에 오르기, 문·계단·탈출구 들어가기)
- 메뉴·전투 버튼은 원래 터치로 눌리므로 따로 만들지 않았다.
- 게임 코드는 건드리지 않고 키보드 이벤트를 흉내 낸다 (Phaser는 `keyCode`로 키를 읽음).
- 쓰는 법: `index.html`의 `<head>`에 `<script src="./touch-controls.js" defer></script>` 추가.
  viewport 메타는 `width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover` 권장 (두 번 탭 확대 방지).
- 가로 화면이 훨씬 보기 좋다. 세로에서는 게임 화면이 작다.
