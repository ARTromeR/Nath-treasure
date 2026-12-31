# Nath-treasure

Ramo de lirios en 3D hecho de letras, con lazo, tarjeta y mensaje final.

## Web (`public/`)

Sitio estático en WebGL2, sin dependencias ni compilación. Vercel publica `public/`.

- Textos y color: `public/config.js`.
- También por URL: `/?para=Ana&inicio=Hola&cierre=Siempre+tuyo.&tema=red` (`tema`: `pink`, `red` o `white`).
- `?t=12` congela la animación en ese segundo.
- Al tocar el corazón empiezan la animación y "Die For You" (reproductor oficial de YouTube, invisible: `public/music.js`). Los navegadores no permiten sonido sin ese toque. La canción y el segundo de inicio están en `config.js`.
- Se arrastra para girar el ramo 360°, también durante la animación. Al mantener presionado el ramo, sus letras forman la carta oculta (`LETTER_*` en `config.js`); otra vez, y vuelve el ramo. `?t=14&carta` la muestra directamente. Zoom hasta 4x: dos dedos o doble toque en el celular; rueda, trackpad, doble clic o teclas `+`, `-` y `0` en PC. Con "reducir movimiento" activo se muestra el ramo terminado.

Probar en local: `python3 -m http.server -d public 8000`

## Python (`python/pink_bouquet_clean.py`)

```bash
pip install numpy pillow
python pink_bouquet_clean.py            # ventana
python pink_bouquet_clean.py --export   # MP4 1080x1920, requiere ffmpeg
```

Textos y color: líneas 22-25. La geometría y los tiempos son los mismos de la web; si cambias uno, cambia el otro.
