// 모바일 터치 조작 버튼 (테스트용, 출시용 아님)
// 게임 코드는 건드리지 않고, 버튼을 누르면 키보드 이벤트를 흉내 내서 보낸다.
//   ◀ ▶ : ← → 키 (걷기, 낙하 조종, 전투에선 ▶ = 박자 공격)  — 누르고 있는 동안 계속 눌린 상태
//   행동 : Space 키 (문·계단·탈출구 들어가기, 전투에선 패링)
//   F J : 전투 중에만 보인다. 박자 공격 (양손으로 번갈아 누르기 좋게 왼쪽 F, 오른쪽 J)
// 메뉴·전투 버튼은 원래 화면을 터치하면 눌리므로 따로 만들지 않았다.
(() => {
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  if (!isTouch) return;

  const KEYS = {
    left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
    right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    action: { key: ' ', code: 'Space', keyCode: 32 },
    f: { key: 'f', code: 'KeyF', keyCode: 70 },
    j: { key: 'j', code: 'KeyJ', keyCode: 74 },
  };

  function sendKey(type, k) {
    const ev = new KeyboardEvent(type, { key: k.key, code: k.code, bubbles: true, cancelable: true, repeat: false });
    // Phaser는 keyCode로 키를 구분하는데, 생성자로는 설정되지 않는 브라우저가 있어 직접 넣는다.
    Object.defineProperty(ev, 'keyCode', { get: () => k.keyCode });
    Object.defineProperty(ev, 'which', { get: () => k.keyCode });
    window.dispatchEvent(ev);
  }

  const style = document.createElement('style');
  style.textContent = `
    html, body { overscroll-behavior: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
    #touch-controls { position: fixed; left: 0; right: 0; bottom: 0; display: flex; justify-content: space-between;
      align-items: flex-end; padding: 12px max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
      pointer-events: none; z-index: 1000; }
    #touch-controls .group { display: flex; gap: 12px; pointer-events: none; }
    #touch-controls button { pointer-events: auto; touch-action: none; width: 64px; height: 64px; border-radius: 50%;
      border: 2px solid rgba(232, 226, 208, 0.55); background: rgba(34, 30, 43, 0.55); color: #e8e2d0;
      font: 700 22px "Noto Sans KR", "Apple SD Gothic Neo", sans-serif; -webkit-tap-highlight-color: transparent; }
    #touch-controls button.wide { width: 84px; font-size: 17px; border-radius: 32px; }
    #touch-controls button.on { background: rgba(240, 199, 94, 0.55); }
    #touch-controls button.beat { display: none; border-color: rgba(255, 224, 138, 0.8); }
    body.in-battle #touch-controls button.beat { display: inline-block; }
    @media (orientation: portrait) {
      #touch-controls button { width: 88px; height: 88px; }
      #touch-controls button.wide { width: 112px; border-radius: 44px; }
    }
  `;
  document.head.appendChild(style);

  const bar = document.createElement('div');
  bar.id = 'touch-controls';
  bar.innerHTML = `
    <div class="group">
      <button data-k="left" aria-label="왼쪽">◀</button>
      <button data-k="right" aria-label="오른쪽">▶</button>
      <button data-k="f" class="beat" aria-label="F 공격">F</button>
    </div>
    <div class="group">
      <button data-k="j" class="beat" aria-label="J 공격">J</button>
      <button data-k="action" class="wide" aria-label="행동">행동</button>
    </div>`;

  const held = new Map(); // button -> pointerId

  function press(btn, pointerId) {
    if (held.has(btn)) return;
    held.set(btn, pointerId);
    btn.classList.add('on');
    sendKey('keydown', KEYS[btn.dataset.k]);
  }

  function release(btn) {
    if (!held.has(btn)) return;
    held.delete(btn);
    btn.classList.remove('on');
    sendKey('keyup', KEYS[btn.dataset.k]);
  }

  for (const btn of bar.querySelectorAll('button')) {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch {}
      press(btn, e.pointerId);
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      btn.addEventListener(t, (e) => {
        if (held.get(btn) === e.pointerId) release(btn);
      });
    }
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // 앱 전환·화면 꺼짐 때 키가 눌린 채로 남지 않게 한다.
  const releaseAll = () => [...held.keys()].forEach(release);
  document.addEventListener('visibilitychange', () => document.hidden && releaseAll());
  window.addEventListener('blur', releaseAll);

  const mount = () => document.body.appendChild(bar);
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
