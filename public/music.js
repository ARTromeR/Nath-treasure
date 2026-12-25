// Reproductor de YouTube invisible. Safari en iPhone solo permite sonido si el toque cae dentro
// del propio reproductor: por eso, hasta que suena, se coloca transparente justo encima del corazón.
export function createSong({ box, mount, ids, start, onTouched }) {
  let player, ready = false, wants = false, index = 0;
  const active = () => ready && [1, 3].includes(player.getPlayerState()); // sonando o cargando
  const hide = () => box.classList.remove("armed");

  window.onYouTubeIframeAPIReady = () => {
    player = new YT.Player(mount, {
      videoId: ids[0], host: "https://www.youtube-nocookie.com",
      playerVars: { start, playsinline: 1, rel: 0, controls: 0, disablekb: 1 },
      events: {
        onReady() { ready = true; player.getIframe().tabIndex = -1; if (wants) play(); else box.classList.add("armed"); },
        onStateChange({ data }) {
          if (data === 1) { wants = true; hide(); onTouched(); }
          if (data === 0) { player.seekTo(start, true); player.playVideo(); } // en bucle
        },
        onError() { if (++index < ids.length) player[wants ? "loadVideoById" : "cueVideoById"]({ videoId: ids[index], startSeconds: start }); },
      },
    });
  };
  const s = document.createElement("script");
  s.src = "https://www.youtube.com/iframe_api"; document.head.append(s);

  // Un toque dentro del iframe no llega a la página, pero sí le quita el foco.
  addEventListener("blur", () => setTimeout(() => {
    if (ready && box.classList.contains("armed") && document.activeElement === player.getIframe()) { wants = true; onTouched(); }
  }));

  function play() {
    wants = true;
    if (!ready) return;
    player.unMute(); player.setVolume(100); player.playVideo();
  }
  return {
    play, hide,
    restart() { if (ready) player.seekTo(start, true); play(); },
    retry() { if (wants && !active()) play(); }, // si el navegador lo bloqueó, el siguiente toque lo intenta otra vez
  };
}
