# Nano Banana — плагин для DeepSeek Harness

Генерация и правка изображений моделями Google Gemini (Nano Banana 2 / 2.1 / Pro /
Lite / 2.5 legacy) прямо из чата: промпт или пути к референсам, выбор модели и
разрешения 1K–4K. Картинка сохраняется в рабочую папку сессии и показывается в
ответе.

Плагин добавляет агенту два инструмента: `nano_banana` (генерация/правка) и
`nano_banana_models` (что доступно ключу).

## Установка

Нужен DeepSeek Harness 0.2.x с профилем (Desktop или `dsh` с `--profile`).

**Из GitHub.** В DSH откройте **Plugins → Add plugin**, вставьте адрес

```
git+https://github.com/aosnafanja/DSH-NanoBanana-plugin.git
```

нажмите **Install**, затем **Enable now**.

**Из локальной папки.** Склонируйте репозиторий (или скопируйте папку на машину)
и укажите в том же диалоге абсолютный путь к ней:

```bash
git clone https://github.com/aosnafanja/DSH-NanoBanana-plugin.git ~/DSH-NanoBanana-plugin
```

При установке по пути плагин подключается ссылкой на папку — не удаляйте и не
перемещайте её после установки.

## Установка в Claude Code

Репозиторий одновременно является плагином и маркетплейсом Claude Code. Плагин
подключает MCP-сервер `nano-banana` (инструменты `nano_banana` и
`nano_banana_models`) и скилл `nano-banana-prompting` с советами по промптам.
Нужны Node.js 18+ и Claude Code 2.1.275 или новее.

```
/plugin install nano-banana --marketplace aosnafanja/DSH-NanoBanana-plugin
```

В более старых версиях то же делается в два шага:

```
/plugin marketplace add aosnafanja/DSH-NanoBanana-plugin
/plugin install nano-banana@dsh-nanobanana
```

При включении плагина Claude Code спросит ключ Gemini API (параметр
`gemini_api_key`) и сохранит его в системное хранилище секретов (на macOS —
Связка ключей), а не в `settings.json`. Задать или сменить ключ позже:

```bash
claude plugin configure nano-banana@dsh-nanobanana
```

или через `/plugin` внутри сессии. Если оставить поле пустым, сервер возьмёт
ключ из переменной окружения `GEMINI_API_KEY`. Учтите, что приложение Claude,
запущенное не из терминала, не читает `~/.zshrc`, поэтому для него надёжнее
параметр плагина. После смены ключа перезапустите Claude Code. Картинки
сохраняются в `outputs/nano-banana/` текущей рабочей папки.

| Файл | Назначение |
|---|---|
| `.claude-plugin/plugin.json` | манифест плагина и запуск MCP-сервера `node ${CLAUDE_PLUGIN_ROOT}/mcp/server.js` |
| `.claude-plugin/marketplace.json` | маркетплейс из одного плагина |
| `skills/nano-banana-prompting/SKILL.md` | советы по промптам и выбору модели |

При любом изменении плагина поднимайте `version` в `.claude-plugin/plugin.json`,
`.claude-plugin/marketplace.json` и `package.json`: Claude Code обновляет
установленный плагин только при смене версии, иначе `claude plugin update`
ответит, что версия уже последняя.

## Ключ API

1. Получите ключ в Google AI Studio: <https://aistudio.google.com/apikey>.
2. Добавьте его в хранилище учётных данных DSH — файл `~/.dsh/.credentials.yaml`,
   секция `refs` (права на файл должны остаться `600`):

   ```yaml
   refs:
     GEMINI_API_KEY: "AIza..."
   ```

   Плагин читает это имя на каждом вызове, поэтому ключ можно заменить без
   перезапуска. Имя задаётся настройкой `apiKeyEnv`.

Другие способы плагин тоже понимает, но для них нужен ручной слой конфигурации:
переменная окружения процесса DSH с именем `apiKeyEnv` или настройка `apiKey`.

Без ключа инструменты возвращают ошибку с этой же подсказкой.

## Модели

| Алиас | Модель | Когда использовать |
|---|---|---|
| `flash` (по умолчанию) | `gemini-3.1-flash-image` — Nano Banana 2 | быстрые итерации, несколько референсов |
| `2.1` | `gemini-nano-banana-2.1` — Nano Banana 2.1 | рабочий вариант flash-класса, лучше текст и многоходовость |
| `lite` | `gemini-3.1-flash-lite-image` | самое дешёвое и быстрое, без сложных многоходовых правок |
| `pro` | `gemini-3-pro-image` — Nano Banana Pro | сложные инструкции, бренд-консистентность, точный текст на картинке |
| `legacy` | `gemini-2.5-flash-image` — Nano Banana | совместимость со старыми ключами, только 1K |

Разрешения: `1K`, `2K`, `4K`; `512` — только для `gemini-3.1-flash-image`.
Пропорции: `1:1`, `2:3`, `3:2`, `3:4`, `4:3`, `4:5`, `5:4`, `9:16`, `16:9`,
`21:9`, `1:4`, `4:1`, `1:8`, `8:1`.

`nano_banana_models` опрашивает `models.list` и дополняет его каталогом известных
моделей: часть моделей (например, `gemini-nano-banana-2.1`) отвечает на вызовы,
хотя API её не анонсирует — такие строки помечены «not advertised».

Фактические размеры кадра: `1K` ≈ 1 Мп (928×1152 при 4:5), `2K` = 1856×2304,
`4K` = 3712×4608. Формат ответа выбирает модель — обычно JPEG.

Глубина рассуждений (`thinking`): `2.1` — `minimal` / `medium` / `high`,
`flash` и `lite` — только `minimal` / `high`, `pro` и `legacy` настройку не принимают.

## Использование

В чате достаточно описать задачу: «сгенерируй украшение на белом песке» или
«отредактируй `source image/ref.png`: добавь зимний свет». Агент вызывает
`nano_banana` с нужными аргументами:

- `prompt` — что нарисовать или как изменить референсы;
- `references` — пути к PNG/JPEG/WebP (до 14 штук; суммарно около 13 МБ до base64);
- `model`, `size`, `aspect_ratio`, `thinking` — модель, разрешение, пропорции, глубина рассуждений;
- `name`, `path` — имя файла и путь сохранения.

Один вызов — одно изображение; для вариантов нужно несколько вызовов (агент может
запускать их параллельно). Результат пишется в папку сессии
(`outputs/nano-banana` по умолчанию), путь возвращается агенту, а картинка
показывается в чате. Последующее чтение файла не требуется.

## Настройки

| Ключ | По умолчанию | Значение |
|---|---|---|
| `apiKey` | пусто | ключ Gemini API напрямую (проще держать его в `refs`) |
| `apiKeyEnv` | `GEMINI_API_KEY` | имя ключа для хранилища учётных данных / окружения |
| `baseUrl` | `https://generativelanguage.googleapis.com` | корень API (прокси — сюда) |
| `defaultModel` | `flash` | алиас или полный id модели |
| `defaultSize` | `2K` | `512`, `1K`, `2K`, `4K` |
| `defaultAspectRatio` | пусто | модель решает сама |
| `defaultThinking` | пусто | уровень рассуждений, если модель его принимает |
| `outputDir` | `outputs/nano-banana` | папка относительно рабочей папки сессии |
| `requestTimeoutMs` | `240000` | таймаут одного запроса |

Настройки живут в `config` строки `nano-banana` в [`cordis.patch.yml`](cordis.patch.yml);
после правки плагин перезагружается сам.

## MCP-сервер: Claude Code, Codex и другие клиенты

Те же два инструмента (`nano_banana`, `nano_banana_models`) с теми же
аргументами доступны как stdio MCP-сервер `mcp/server.js`. Логика имён файлов,
сохранения и референсов общая с DSH-плагином (`core.js`), поэтому результат
одинаковый: файл в `outputs/nano-banana` рабочей папки, превью картинки прямо
в ответе инструмента.

Нужен Node.js 18.17+; зависимостей нет, `npm install` не нужен. Склонируйте
репозиторий и используйте абсолютный путь к `mcp/server.js`:

```bash
git clone https://github.com/aosnafanja/DSH-NanoBanana-plugin.git ~/DSH-NanoBanana-plugin
```

Ключ сервер берёт из переменной окружения `GEMINI_API_KEY` (ключ из
<https://aistudio.google.com/apikey>).

### Claude Code

Одной командой, для всех проектов пользователя:

```bash
claude mcp add nano-banana --scope user \
  -e GEMINI_API_KEY=AIza... \
  -- node ~/DSH-NanoBanana-plugin/mcp/server.js
```

Или в `.mcp.json` проекта — ключ подставится из окружения, в репозиторий он не
попадёт:

```json
{
  "mcpServers": {
    "nano-banana": {
      "command": "node",
      "args": ["/Users/me/DSH-NanoBanana-plugin/mcp/server.js"],
      "env": { "GEMINI_API_KEY": "${GEMINI_API_KEY}" }
    }
  }
}
```

Проверка: `claude mcp list` показывает `nano-banana … ✓ Connected`, а в сессии
`/mcp` — два инструмента. Claude Code запускает сервер в папке проекта, туда же
пишутся картинки. Если генерация в `pro`/`4K` обрывается по таймауту клиента,
поднимите `MCP_TOOL_TIMEOUT` (мс) перед запуском `claude`.

### Codex

В `~/.codex/config.toml`:

```toml
[mcp_servers.nano-banana]
command = "node"
args = ["/Users/me/DSH-NanoBanana-plugin/mcp/server.js"]
env = { GEMINI_API_KEY = "AIza..." }
# Генерация идёт дольше стандартных 60 секунд Codex.
tool_timeout_sec = 300
```

Или командой `codex mcp add nano-banana --env GEMINI_API_KEY=AIza... -- node
~/DSH-NanoBanana-plugin/mcp/server.js` и затем добавьте `tool_timeout_sec` в
появившуюся секцию. Проверка: `codex mcp list` и `/mcp` внутри сессии. Сервер
пишет картинки в папку, из которой запущен Codex; чтобы зафиксировать её, задайте
`NANO_BANANA_WORKSPACE`.

### Без клонирования

Сервер можно запускать и через npx прямо из GitHub (первый запуск скачает
репозиторий): `npx -y github:aosnafanja/DSH-NanoBanana-plugin` вместо
`node …/mcp/server.js`.

### Переменные окружения

| Переменная | По умолчанию | Значение |
|---|---|---|
| `GEMINI_API_KEY` | — | ключ Gemini API (обязателен) |
| `NANO_BANANA_API_KEY_ENV` | `GEMINI_API_KEY` | взять ключ из переменной с другим именем |
| `NANO_BANANA_WORKSPACE` | папка запуска сервера | куда писать картинки и от чего считать относительные пути |
| `NANO_BANANA_OUTPUT_DIR` | `outputs/nano-banana` | папка внутри рабочей |
| `NANO_BANANA_MODEL` | `flash` | модель по умолчанию |
| `NANO_BANANA_SIZE` | `2K` | разрешение по умолчанию |
| `NANO_BANANA_ASPECT_RATIO` | пусто | пропорции по умолчанию |
| `NANO_BANANA_THINKING` | пусто | уровень рассуждений по умолчанию |
| `NANO_BANANA_TIMEOUT_MS` | `240000` | таймаут запроса к Gemini |
| `NANO_BANANA_INLINE_MAX_BYTES` | `3670016` (3,5 МБ) | крупнее — картинка только сохраняется, без превью в ответе; `0` выключает превью |
| `GEMINI_BASE_URL` | `https://generativelanguage.googleapis.com` | корень API (прокси) |

Те же правила, что у плагина: заданный моделью `path` вне рабочей папки
отклоняется, существующие файлы не перезаписываются (`-2`, `-3`…), до 14
референсов и около 13 МБ на запрос.

## Ограничения

- Каждый вызов — платный запрос к Gemini API; `pro` и `4K` заметно дороже.
- Промпт и все референсы отправляются в Google; на выходе картинка с водяным знаком SynthID.
- Суммарный бюджет референсов — около 13 МБ сырых байт (лимит inline-запроса
  Gemini ≈ 20 МБ вместе с base64), поэтому 3–4 крупных 2K-референса уже могут
  не пройти; уменьшайте файлы или отправляйте их по одному.
- Превью в чате ужимается хранилищем вложений: для 4K картинка показывается
  уменьшенной, в результате это помечается как «preview downscaled».
- Имена файлов из кириллического промпта транслитерируются; если транслит пуст,
  берётся `nano-banana`.
- Существующий файл не перезаписывается: при совпадении имени добавляется
  суффикс `-2`, `-3` и так далее, а в результате возвращается реальный путь.
- Плагин пишет только в рабочую папку сессии; заданный моделью `path` за её
  пределами отклоняется.

## Структура

| Файл | Назначение |
|---|---|
| `index.js` | DSH-плагин: регистрация инструментов, ключ из хранилища DSH, файловая система сессии, превью-вложения |
| `core.js` | общее для DSH и MCP: схемы инструментов, референсы, имена и запись файлов, тексты результата |
| `mcp/server.js` | stdio MCP-сервер для Claude Code, Codex и других клиентов |
| `gemini.js` | алиасы моделей, разрешения и пропорции, HTTP-клиент, разбор ошибок |
| `cordis.patch.yml` | строка плагина и значения по умолчанию |
| `locale/*.json` | название и описание для страницы Plugins |
| `icon.svg` | иконка плагина |
| `test/` | тесты DSH-плагина и MCP-сервера против локальной заглушки Gemini (`npm test`) |
