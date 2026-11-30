# Steppe Ridge 4x4 (HTML5 + CSS3 + JavaScript)

3D off-road hill-climb & 11-car mountain rally game built purely with **HTML, CSS, and Vanilla JavaScript (ES Modules)** — ready to publish directly on **GitHub Pages** with zero build steps.

## Файлҳои асосӣ / Project Files
- `index.html` — саҳифаи асосии бозӣ (with Three.js CDN importmap)
- `style.css` — дизайни пурраи HUD, руль, педалҳо ва гараж
- `js/config.js` — 6 мошини 4x4, такмилдиҳӣ (Upgrades) ва биомҳои табиӣ
- `js/physics.js` — физикаи амортизатор, Нитро бо кулдаун ва 10 рақиби AI
- `js/vehicleBuilder.js` — моделҳои 3D-и мошинҳо ва алангаи Нитро
- `js/scene3d.js` — табиати 3D, камераи 360°, изи чархҳо, дуд ва чангу лой
- `js/audio.js` — садои мотор ва эффектҳо (Web Audio API)
- `js/main.js` — идоракунии бозӣ, клавиатура, рули сенсорӣ ва интерфейс

## Чӣ тавр ба GitHub Pages гузоред / How to Publish to GitHub Pages
1. Дар GitHub як repository-и нав созед (масалан `steppe-ridge-4x4`).
2. Файлҳои `index.html`, `style.css` ва папкаи `js/`-ро ба repository бор кунед (Upload files ё `git push`).
3. Ба **Settings → Pages** дароед.
4. Дар қисми **Build and deployment → Source** варианти **Deploy from a branch**-ро интихоб кунед, шохаи `main` ва папкаи `/ (root)`-ро монда **Save** пахш кунед.
5. Пас аз 1–2 дақиқа бозии шумо дар линки `https://<username>.github.io/steppe-ridge-4x4/` кор мекунад!

## Идоракунӣ / Controls
- **↑ / W** — Газ (Accelerate)
- **↓ / S** — Тормоз / Бозгашт (Brake / Reverse)
- **← / →** ё **A / D** — Чамбарак / Руль (Steer)
- **Space / Shift** — Нитро / Супер газ (Limited Nitro + Cooldown)
- **Mouse Drag** ё **Q / E** — Гардиши 360° камера (360° Camera Orbit)
- **C** — Иваз кардани камера (Chase / Side 3D / 360°)
- **Esc / P** — Пауза, **R** — Аз нав оғоз
