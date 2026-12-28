## Длинные названия в боковой панели Codex

- Дата: 2026-12-28.
- Ветка: master.
- Полная шапка передаётся первой строкой. Для длинного имени краткая подпись сохраняет номер целиком. Метка идёт до повтора заголовка.
- Каждое известное сокращение исправляется один раз с учётом отложенного подтверждения. Другая подпись прекращает наблюдение.

## Прокрутка файла в окне Bash-скрипта

- Дата: 2026-12-24.
- Ветка: master.
- Поле кода получает явную высоту контейнера. CodeMirror закрепляет `position: relative`, поэтому растягивание через `inset` не ограничивало высоту и длинный файл обрезался.
- Место под полосу прокрутки зарезервировано, при её появлении строки не переносятся заново.

## Заголовок для боковой панели Codex

- Дата: 2026-12-21.
- Ветка: master.
- Полная шапка промпта передаётся в начале запроса Codex, в файле для Web и в поле названия прямой команды.
- Сохранение имени через App Server и обновление подписи в открытой панели проверяются отдельно.

## Группировка промптов и цвет названий пользовательских групп

- Дата: 2026-12-17.
- Ветка: master.
- В режиме «Статусы+Группы» по статусам выводятся только промпты без групп. Остальные видны в каждой назначенной группе.
- В режиме «По статусу» по-прежнему видны все промпты, прошедшие фильтры.
- В обоих режимах с пользовательскими группами цвет применяется только к названию. Фон, стрелка и счётчик сохраняют цвета темы.

## Именование чатов в отдельных расширениях Codex и Claude Code

- Дата: 2026-12-17.
- Ветка: master.
- Codex определяет новый диалог по метке и папке, затем проверяет сохранённое имя через App Server.
- Claude Code принимает имя через UserPromptSubmit при отправке. SDK сохраняет резервное переименование.

## Название чата из шапки промпта

- Дата: 2026-12-15.
- Ветка: master.
- При запуске в Agent и Plan раздел «Название чата» передаёт полную строку шапки, включая имя рабочей области и номер задачи.
- Встроенное переименование сессии использует тот же заголовок. Терминал OpenCode сохраняет короткую подпись.
- Привязка Claude хранит исходную область. Фоновая сверка сохраняет старые названия и повторяет неудавшееся переименование нового чата независимо от расчёта времени.

## Без номера: Пустая запись в списке промптов

- Дата: 2026-12-08.
- Ветка: master.
- Закрытие и переключение сравнивают введённые поля с настройками, показанными при открытии. Одной заметки достаточно для сохранения черновика.
- Список связывает временную строку с открытой формой. Позднее сохранение предыдущего промпта сохраняет выделение новой строки.
- Выбор учитывает номер запроса; старый хост подтверждает UUID состоянием списка. Закрытие пустой формы снимает её строку, неоднозначный UUID требует выбора папки.
- Удаление по UUID защищает запись, занявшую прежнее имя папки. Межпроцессная блокировка сериализует сверку и публикацию общего индекса.

## Без номера: Лишняя вкладка черновика при закрытии промпта

- Дата: 2026-12-08.
- Ветка: master.
- Закрытие сохраняет правки и завершает работу с вкладкой, даже если ещё загружаются списки языков и фреймворков.
- При ошибке записи редактор по-прежнему открывает отдельную копию черновика.

## Без номера: Сохранение правок сразу после создания промпта

- Дата: 2026-12-01.
- Ветка: master.
- При первом сохранении редактор сразу получает имя созданной папки. Если подтверждение задержалось в Tunnel, изменения проектов и текста сохраняются в этой папке, в том числе при переходе к другому промпту.
- Привязка действует для формы, создавшей папку. После повторного открытия сохраняются обычные проверки каталога и UUID.
- Фоновое переименование переносит привязку формы. При переключении изменения записываются под блокировкой UUID с сохранением независимых правок другого окна.
- При повторном сохранении с прежним именем папки открытая форма получает подтверждение по исходному запросу. Внешний перенос по-прежнему требует повторного открытия.
- Ранний ответ с именем папки сохраняет основу полей черновика. Закрытие и переключение записывают только локальные правки, в том числе во время переименования. При двух переносах подтверждение принимается и на промежуточном имени.
- При временном отказе во время закрытия запись повторяется один раз. При окончательной ошибке открывается копия полного черновика. Редактор подтверждает показанные внешние поля и принимает результат последнего из быстрых сохранений после переименования.
- При фоновом переименовании учитывается версия полей, показанная форме. Восстановленный из памяти черновик открывается с отметкой несохранённых изменений и остаётся в резерве до записи.
- После переименования подтверждаются показанные текст и отчёт. Резерв из памяти можно открыть отдельно из уведомления или палитры команд, в том числе после перемещения папки.
- Все пути сохранения проверяют конфликт отчёта под блокировкой. Ручная запись и смена статуса сохраняют независимые изменения второго окна, а обработчик внешнего конфига учитывает ввод, сделанный во время синхронизации.

## 000: Уведомления Bash и управление списками в «Обзоре»

- Дата: 2026-11-27.
- Ветка: master.
- При двух группах редакторов слева и справа «Обзор» скрывается, если соседняя группа не уже группы промпта. Разделение пополам и закрытие соседней группы меняют видимость в первом кадре. Возврат сохраняет черновик и ширину формы даже после неравного разделения.
- Строку скрипта можно перетащить внутри её папки. У шкалы видны фон и контур до правого края колонки названия. Она выступает на 4 px слева и на 2 px сверху и снизу от названия. У соседних запусков сохраняется шаг строк 24 px. При завершении команды шкала показывает 100% ещё секунду, повторный запуск доступен сразу.
- После завершения запуска из виджета Taskbar Preview Panel получает результат через свой обработчик. При ручном запуске файла уведомления нет.
- Каждая категория быстрых команд запоминает раскрытие. Поиск временно показывает совпадения.
- В общей инструкции добавлено правило для ссылок с UUID или `Hlp::hashIdEncode`.

## 000: Быстрая команда в открытый разговор Claude Code

- Дата: 2026-11-25.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: виджет вставляет команду в поле существующего разговора Claude Code для целей «Claude Code» и «Текущий».
- Ключевые моменты: в браузере, при закрытом чате или нескольких видимых разговорах текст доступен для ручной вставки.
- Файлы:
    CHANGELOG.md
    README.md
    docs/rules/map.md
    docs/rules/Промпты/Сохранение_и_список_без_номера.md
    package.json
    src/providers/editorPanelManager.ts
    tests/editorPanelManager.test.ts

## Без номера: Команда alek-server

- Дата: 2026-11-24.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: команда выполняет задание через SentinelX на перечисленных серверах и показывает результат по каждому.
- Ключевые моменты: повторные имена одного хоста объединяются. Недоступность одного сервера видна отдельной строкой.
- Файлы:
    CHANGELOG.md
    README.md
    share/server.instructions.md

## 000: Проекты и редактор Bash

- Дата: 2026-11-24.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: виджет группирует скрипты по проектам. Можно свернуть одну группу или все сразу, искать по пути и названию проекта. Раскрытие групп сохраняется между открытиями «Обзора». В строках видны длительность последнего запуска и постоянные кнопки истории, редактирования и скрытия. Пути выровнены по левому краю. В вертикальной истории полосы сравнивают подтверждённые длительности запусков. Готовый каталог открывается без повторного поиска. В проектах скрыты общие папки, различающиеся пути собраны в подгруппы.
- Ключевые моменты: список прокручивается вместе с «Обзором». Встроенный редактор Bash поддерживает подсветку, поиск, замену, отмену и переход к строке. Перенос виджета между колонками сохраняет позицию ввода. При закрытии фокус и выделение возвращаются исходному полю, если ввод остаётся в редакторе. В чате и соседних панелях можно продолжать печатать при открытом диалоге. Строка скрипта занимает 24 px. Путь расположен справа от названия и при нехватке места сокращается слева. Поле кода использует фон обычного поля. Повторный выбор того же файла сохраняет относительный путь и позволяет закрыть окно без подтверждения. В заметках и командах отмена ввода восстанавливает исходные окончания строк. Во время запуска видны серые индикатор и счётчик, длительность и история окрашены по коду завершения. Редактор сохраняет размер в границах панели, терминал сохраняет выбранную вкладку «Обзора».
- У файлов самой общей папки есть заголовок, когда в проекте есть скрипты в подпапках. Время показано слева от часов истории.
- Активная полоса в строке и истории Bash заполняется по длительности предыдущего измеренного запуска. Список быстрых команд прокручивается вместе с «Обзором».
- Проекты и папки отделены тонкими рамками, заголовок проекта выделен фоном темы.
- Подгруппы сворачиваются и скрываются вместе с новыми скриптами. Звезда выделяет название жирным. Проекты, подгруппы и скрипты можно переставлять стрелками. Формат длительности зависит от ширины. Если последний запуск завершился без измерения, у часов видно ближайшее известное время. В истории у каждого запуска своё значение.
- Файлы:
    CHANGELOG.md
    README.md
    docs/rules/map.md
    docs/rules/Промпты/Bash_скрипты_000.md
    docs/rules/Промпты/Сохранение_и_список_без_номера.md
    esbuild.webview.mjs
    package-lock.json
    package.json
    src/constants/webview.ts
    src/extension.ts
    src/providers/bashScriptsHostController.ts
    src/providers/editorPanelManager.ts
    src/services/bashScriptFile.ts
    src/services/bashScriptsService.ts
    src/services/quickCommandSettings.ts
    src/services/stateService.ts
    src/services/userSettingsSnapshot.ts
    src/types/bashScripts.ts
    src/types/promptDashboardPreferences.ts
    src/utils/webviewHtml.ts
    src/webview/editor/components/GitOverlay.tsx
    src/webview/editor/components/PromptDashboard.tsx
    src/webview/editor/components/QuickCommandModal.tsx
    src/webview/editor/components/QuickCommandsWidget.tsx
    src/webview/editor/components/SortableEditorSections.tsx
    src/webview/editor/components/TextArea.tsx
    src/webview/editor/components/bashScripts/BashScriptCodeEditor.tsx
    src/webview/editor/components/bashScripts/BashScriptEditor.tsx
    src/webview/editor/components/bashScripts/BashScriptEditorHost.tsx
    src/webview/editor/components/bashScripts/BashScriptRow.tsx
    src/webview/editor/components/bashScripts/BashScriptsWidget.tsx
    src/webview/editor/components/bashScripts/bashScriptCodeEditorStyles.ts
    src/webview/editor/components/bashScripts/bashScriptCodeMirror.mts
    src/webview/editor/components/bashScripts/bashScriptGroups.ts
    src/webview/editor/components/bashScripts/bashScriptsStyles.ts
    src/webview/editor/components/bashScripts/useBashScripts.ts
    src/webview/editor/components/quickNotes/QuickNoteModal.tsx
    src/webview/editor/components/quickNotes/QuickNotePreview.tsx
    src/webview/editor/components/quickNotes/QuickNotesBoard.tsx
    src/webview/editor/components/quickNotes/QuickNotesSection.tsx
    src/webview/editor/components/quickNotes/QuickNotesWidget.tsx
    src/webview/editor/components/quickNotes/quickNotesFocus.ts
    src/webview/editor/components/quickNotes/useQuickNotesActions.tsx
    src/webview/memory/components/KnowledgeGraph.tsx
    src/webview/quickNotes/QuickNotesBoardApp.tsx
    src/webview/shared/textareaValue.ts
    tests/bashScriptEditorSize.test.tsx
    tests/bashScriptGroups.test.tsx
    tests/promptDashboardPreferences.test.ts
    tests/bashScriptTimeline.test.tsx
    tests/bashScriptsCache.test.ts
    tests/bashScriptsHostController.test.ts
    tests/bashScriptsService.test.ts
    tests/bashScriptsWidget.test.tsx
    tests/quickNotesFocus.test.tsx
    tests/stateService.test.ts
    tests/widgetTextareaUndo.test.tsx

## 000: Выбор области заметки и шаблоны быстрых команд

- Дата: 2026-11-22.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: кнопка «Проект» расположена справа от цветов новой заметки.
- Ключевые моменты: при смене области черновик остаётся раскрытым. После щелчка можно продолжить ввод с прежней позиции.
- По ревью: предпросмотр закрывается при уходе из webview. «Свой цвет» показывает клавиатурный фокус.
  DOM-тесты проверяют уход из предпросмотра и сохранение раскрытого черновика с текстом и кареткой при смене области.
- Быстрые команды получили название и многострочный текст. Шесть переменных доступны в окне редактирования.
  Вставка и копирование подставляют контекст открытого промпта. Старые команды сохраняют прежний текст.
  Пустая команда показывает предупреждение, успешная вставка завершается без уведомления.
- «Предпросмотр» показывает несохранённый текст с подстановкой переменных. При вводе, смене промпта
  и внешнем переносе его папки результат обновляется. Ошибки отображаются внутри окна.
- После ревью форма сохраняет черновик до подтверждения хоста. Исправлены конфликты и восстановление
  настроек команд, ручной возврат шаблонов старого клиента, фокус предпросмотра, CRLF и путь архивного промпта.
  Диалоги заметки и команды центрируются по видимой области панели с виджетами.
- Файлы:
    CHANGELOG.md
    README.md
    docs/rules/map.md
    docs/rules/Промпты/Быстрые_заметки_174.md
    docs/rules/Промпты/Сохранение_и_список_без_номера.md
    package-lock.json
    package.json
    src/constants/webview.ts
    src/providers/editorPanelManager.ts
    src/services/openCodeCliService.ts
    src/services/quickCommandSettings.ts
    src/services/stateService.ts
    src/services/storageService.ts
    src/types/messages.ts
    src/types/promptDashboardPreferences.ts
    src/utils/promptDashboard.ts
    src/utils/quickCommandTemplate.ts
    src/utils/webviewHtml.ts
    src/webview/editor/EditorApp.tsx
    src/webview/editor/components/PromptDashboard.tsx
    src/webview/editor/components/QuickCommandModal.tsx
    src/webview/editor/components/QuickCommandsWidget.tsx
    src/webview/editor/components/quickNotes/QuickNoteModal.tsx
    src/webview/editor/components/quickNotes/QuickNotePreview.tsx
    src/webview/editor/components/quickNotes/QuickNotesWidget.tsx
    src/webview/editor/components/quickNotes/WidgetDialogOverlay.tsx
    src/webview/editor/components/quickNotes/quickNotesStyles.ts
    src/webview/editor/quickCommandSave.ts
    tests/editorPanelManager.test.ts
    tests/openCodeCliService.test.ts
    tests/promptDashboardComponent.test.tsx
    tests/promptDashboardPreferences.test.ts
    tests/quickCommandModal.test.tsx
    tests/quickCommandSettings.test.ts
    tests/quickCommandsWidget.test.tsx
    tests/quickNotesComponents.test.tsx
    tests/quickNotesFocus.test.tsx
    tests/quickNotesWidgetFixture.ts
    tests/stateService.test.ts
    tests/storageServiceContextFiles.test.ts

## Без номера: Интерактивный выбор исправлений после ревью

- Дата: 2026-11-20.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: `/alek-review` показывает замечания перед формой и ждёт выбора исправлений в активном ходе.
- Ключевые моменты: `accepted` подтверждает приём запроса. Для перехода к исправлениям требуется ответ пользователя.
- Файлы:
    CHANGELOG.md
    share/review.instructions.md

## Без номера: Запуск фоновых задач после стартовых расширений VS Code

- Дата: 2026-11-20.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: восстановленная вкладка сразу показывает промпт. Каталог моделей и операции аккаунтов
  ждут только связанных провайдеров. Подготовка локального контекста ждёт активацию Prompt Manager.
- Ключевые моменты: ожидание ограничено 10 секундами. Задержка Copilot оставляет доступными другие блоки «Аккаунтов».
  Канал Prompt Manager с включённой отладкой показывает ожидаемых провайдеров. Закрытие окна отменяет ожидание.
- Файлы:
    CHANGELOG.md
    README.md
    docs/rules/Git/Генерация_сообщений_коммитов_172.md
    docs/rules/map.md
    docs/rules/Аккаунты/Аккаунты_без_номера.md
    docs/rules/Промпты/Быстрые_заметки_174.md
    docs/rules/Чаты/Каталог_моделей_172.md
    src/extension.ts
    src/providers/codexAccountsStatusBarProvider.ts
    src/providers/copilotUsagePanelManager.ts
    src/providers/editorPanelManager.ts
    src/providers/sidebarProvider.ts
    src/providers/trackerPanelManager.ts
    src/services/aiService.ts
    src/services/claudeStatusLineService.ts
    src/services/copilotUsageService.ts
    src/services/promptDashboardService.ts
    src/services/startupExtensions.ts
    src/utils/promptManagerOutput.ts
    tests/accountsPanelManager.test.ts
    tests/aiService.test.ts
    tests/claudeStatusLineCollector.test.ts
    tests/copilotUsageAuthError.test.ts
    tests/editorPanelManager.test.ts
    tests/promptDashboardService.test.ts
    tests/startupExtensions.test.ts

## Без номера: Дубли промпта при переименовании

- Дата: 2026-11-19.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: сохранения одного UUID в общей папке проходят по очереди. При запоздавшем
  сохранении редактор сообщает о смене каталога. Список и редактор сохраняют выбранную
  запись при наличии исторических копий с одинаковым UUID.
  Старый промпт без права записи доступен при открытии по UUID и при наведении в списке. Очередь сохраняет
  последнюю правку при переименовании. Новый каталог наследует права хранилища, а история
  учитывает физическую папку промпта и привязку импортированной копии к разговору Claude.
- Файлы:
    src/services/storageService.ts
    src/utils/sidebarSelection.ts
    src/providers/editorPanelManager.ts
    tests/storageServiceContextFiles.test.ts
    tests/editorPanelManager.test.ts

## Без номера: Проверка изложения от лица разработчика при ревью

- Дата: 2026-11-19.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: ревью по `/alek-review` и `/alek-review-MR` проверяет комментарии, документацию,
  отчёты, сообщения коммитов, название и описание МР на упоминания ИИ, моделей, агентов
  и истории подготовки материала; подтверждённые места выводятся замечанием `[Info]`
  с цитатой и нейтральной формулировкой от лица разработчика.
- Ключевые моменты: в изменённых документах и инструкциях проверяется весь документ,
  в коде — добавленные и изменённые фрагменты. Названия продуктов и технологий, описание самого
  продукта, примеры в инструкциях, реальные авторы и лицензии нарушением не считаются.
  Общая инструкция явно запрещает подписи `Co-Authored-By` и «Generated with …» от агентов
  и включает эту проверку в ревью своей работы, правила отчёта и финальную проверку.
- Файлы:
    CHANGELOG.md

## 174: Виджет «Быстрые заметки»

- Дата: 2026-11-18.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: в панели «Обзор» страницы промпта появился виджет «Быстрые заметки»: заметка добавляется вводом
  и Enter, Ctrl+Enter открывает её окно. Заметки рабочей области хранятся в `.vscode/prompt-manager/quick-notes.json`,
  глобальные — в `~/.vscode/prompt-manager/quick-notes.json`, файлы — копиями в `quick-notes-files/`.
  Окно заметки работает с черновиком («Сохранить / Отмена»), чек-листом с AI-предложением пункта, файлами
  с превью и плиткой «+» и кнопкой «В промпт»; доска на отдельной вкладке редактора показывает стикеры
  с группировкой по цвету и области и переносом.
- Ключевые моменты: заметки получают данные отдельным каналом сообщений и не входят в снимок dashboard; секция
  `quickNotes` раскрывается без обновления Git, Docker и ToDo. Запись атомарная с проверкой изменения файла
  другим окном, повреждённый JSON не перезаписывается, неизвестные поля сохраняются. Сохранение черновика
  отклоняется при изменении заметки в другом окне. Новые файлы черновика лежат в `.pending` до сохранения.
  Промпт из заметки создаётся без открытия редактора: сначала сохраняется, затем получает файлы в `context/`.
  Сообщения виджета и доски обрабатывает общий контроллер расширения; отказ записи показывается сообщением,
  а текст новой заметки возвращается в поле.
  По итогам ревью: оба файла переноса между областями заменяются одним синхронным шагом; символические ссылки
  ниже папки хранилища не используются; операции панелей проверяются расширением; окно заметки и его черновик
  хранятся на уровне панели «Обзор» и переживают перестройку колонок; сочетания клавиш работают в любой раскладке.
  Доработки 2026-11-19: поле новой заметки на доске закрывается при уходе фокуса и сохраняет неотправленный текст;
  меню «⋯» панели «Обзор» скрывает виджеты общей настройкой `promptManager.dashboardPreferences.hiddenSections`,
  скрытые виджеты не загружают данные (как свёрнутые), снова показанный загружается как раскрытый.
  Повторное сохранение из окна не удаляет вложение с суффиксом имени: имена сохранённых копий задаёт расширение
  по id; у глобальной заметки ссылка на промпт другой рабочей области не снимается, промпт с другим UUID
  не открывается; AI-название новой заметки принимается в окне без ложного конфликта; операция `create`
  из webview не задаёт ссылку на промпт и вложения.
  Настройки вида — application-настройки `promptManager.dashboardPreferences.quickNotes.*`; метка совместимости
  webview обновлена.
  Доработки 2026-11-20: лупа управляет поиском и цветами. Поле новой заметки остаётся раскрытым во время
  записи и распознавания, расшифровка дописывается в черновик и возвращает курсор в конец.
  «Очистить» оставляет курсор в пустом поле. «Отмена» сбрасывает и сворачивает черновик без активной диктовки.
  Меню ПКМ показывает подписи в одну строку. При копировании непустого чек-листа без описания двоеточие
  ставится после названия. Повторная генерация пункта сразу показывает загрузку.
  Категории, порядок команд и агент сохраняются между рабочими областями. Доступны перенос внутри категории,
  копирование и подтверждение удаления. Список строк остаётся совместимым со старыми версиями.
  «Текущий» учитывает раскрытую боковую панель Codex, Claude Code или встроенного чата в VS Code 1.96+
  и выбранные вкладки редактора. Проверка видимости работает в том числе через Tunnel.
  При нескольких окнах учитываются вкладки окна виджета. Для неоднозначной цели доступна ручная вставка.
  Просроченный запрос через Tunnel пропускается. Если поле Copilot скрыто от расширений, подтверждается
  передача команды и сохраняется буфер. При отказе переименования у прежнего имени остаётся категория.
  Индикатор снимается по ответу или таймауту. Успех во встроенном чате подтверждается по обновлению поля.
  Черновик OpenCode CLI доступен после автоотправки, Codex на локальном X11 фокусирует поле перед вставкой.
  Раскрытая карточка статуса показывает «В работе» рядом со шкалой. Git diff готовится параллельно,
  шаги 1 и 2 Git Flow используют одну проверку ветки.
  Цвет строки состояния зависит от доли использованной квоты при обоих режимах отображения.
  Поле добавления сворачивается после подтверждения записи. Копирование включает название,
  отличающееся описание и чек-лист. Ctrl+ЛКМ выделяет группу для действий из меню ПКМ.
  При сборке проверяется каждый настроенный реестр Tunnel, общая установка учитывается один раз.
  Подписи группового меню показывают число выбранных заметок. Квоты Codex, Claude Code и Copilot
  читаются из общего каталога пользователя, с одной межпроцессной блокировкой на провайдера.
  Повторное чтение снимка Copilot сохраняет локальный расход. Лишние колонки в настройках пропускаются,
  черновик команды сохраняется в исходную строку после удаления соседней. Ранняя пауза остаётся в силе,
  файлы неудачного дублирования заметки удаляются.
- Файлы:
  CHANGELOG.md
  README.md
  docs/rules/map.md
  docs/rules/Промпты/Быстрые_заметки_174.md
  docs/rules/Промпты/Сохранение_и_список_без_номера.md
  esbuild.webview.mjs
  package.json
  src/constants/webview.ts
  src/extension.ts
  src/providers/editorPanelManager.ts
  src/providers/quickNotesBoardPanelManager.ts
  src/providers/quickNotesHostController.ts
  src/services/aiService.ts
  src/services/quickNotesService.ts
  src/services/stateService.ts
  src/services/storageService.ts
  src/types/messages.ts
  src/types/promptDashboard.ts
  src/types/promptDashboardPreferences.ts
  src/types/quickNotes.ts
  src/utils/aiPromptBuilders.ts
  src/utils/promptDashboard.ts
  src/utils/quickNotes.ts
  src/webview/editor/EditorApp.tsx
  src/webview/editor/components/PromptDashboard.tsx
  src/webview/editor/components/SortableEditorSections.tsx
  src/webview/editor/components/quickNotes/QuickNoteIcon.tsx
  src/webview/editor/components/quickNotes/QuickNoteModal.tsx
  src/webview/editor/components/quickNotes/QuickNotesBoard.tsx
  src/webview/editor/components/quickNotes/QuickNotesSection.tsx
  src/webview/editor/components/quickNotes/QuickNotesWidget.tsx
  src/webview/editor/components/quickNotes/quickNotesFocus.ts
  src/webview/editor/components/quickNotes/quickNotesStyles.ts
  src/webview/editor/components/quickNotes/useQuickNotesActions.tsx
  src/webview/editor/components/quickNotes/useQuickNotesClient.ts
  src/webview/quickNotes/QuickNotesBoardApp.tsx
  src/webview/quickNotes/index.tsx
  src/webview/shared/clipboardImages.ts
  tests/aiPromptBuilders.test.ts
  tests/editorApp.test.tsx
  tests/editorPanelManager.test.ts
  tests/promptDashboard.test.ts
  tests/promptDashboardComponent.test.tsx
  tests/promptDashboardPreferences.test.ts
  tests/quickNotes.test.ts
  tests/quickNotesComponents.test.tsx
  tests/quickNotesHostController.test.ts
  tests/quickNotesService.test.ts
  tests/stateService.test.ts

## 173: Настройка ширины панелей промпта с сохранением

- Дата: 2026-11-17.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: на странице промпта разделитель между формой и виджетами меняет их относительную ширину
  мышью, пером, касанием и клавиатурой; Enter и двойной щелчок возвращают автоматическую ширину.
- Ключевые моменты: доля ширины формы хранится в application-настройке `promptManager.editor.panelSplitRatio`
  (`null` — автоматическая ширина), общая для промптов, вкладок и рабочих областей и передаётся Settings Sync.
  Разделитель занимает промежуток 18 px: в покое едва заметная линия 1 px, отступы по 8 px до панелей.
  Минимумы 300/320 px сохранены; вертикальная компоновка ниже 638 px; при 638 px разделитель отключён.
  Предпросмотр меняет ширину в DOM раз в кадр без перерисовки редактора; завершённый жест записывается один раз,
  отмены и изменение размера окна ничего не записывают. Профиль колонок виджетов во время жеста не меняется,
  поэтому данные виджетов перезапрашиваются не более одного раза после отпускания.
  Отсутствие поля в старых сообщениях не сбрасывает долю; перенос legacy-настроек ключ не создаёт;
  отклонённое значение повторяется щелчком, возвратом к той же ширине или нажатием на краю диапазона;
  без ошибки записи такие действия долю не перезаписывают. Начальная ширина жеста берётся в момент порога.
  Предпросмотр задаётся CSS-переменной поверх стилей React и снимается без восстановления прежних значений.
- Файлы:
  CHANGELOG.md
  README.md
  docs/rules/map.md
  docs/rules/Промпты/Сохранение_и_список_без_номера.md
  package.json
  src/i18n/translations.ts
  src/services/stateService.ts
  src/types/promptEditorLayout.ts
  src/utils/promptDashboard.ts
  src/utils/promptUiSettings.ts
  src/webview/editor/components/PromptDashboard.tsx
  src/webview/editor/components/PromptPanelSplitter.tsx
  src/webview/editor/EditorApp.tsx
  tests/editorApp.test.tsx
  tests/editorPanelManager.test.ts
  tests/promptDashboard.test.ts
  tests/promptDashboardComponent.test.tsx
  tests/promptEditorLayout.test.ts
  tests/promptPanelSplitter.test.tsx
  tests/promptUiSettings.test.ts
  tests/stateService.test.ts

## 172: Проверка Kilo перед генерацией коммита

- Дата: 2026-11-17.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Git Flow использует порядок активное Kilo → внутренний генератор → штатный Copilot.
- Ключевые моменты: генерация больше не активирует Kilo; проверка предшествует Git discovery, таймерам и SCM.
  Выключенный AI или отсутствие ответа LM переводят запрос к Copilot; шаблонный успех заменён пустым результатом.
  Ошибки контекста и обязательных инструкций завершают проект; внутренний успех не использует SCM.
  Предварительный сбор заменён проверкой staged; внутренний контекст ограничен небольшими текстовыми патчами.
  Документация используется только без подходящего кода; выключенный внутренний AI не запускает сбор контекста.
  Замеры отделяют подготовку Prompt Manager от всей штатной команды Copilot и подтверждения доставки.
  Внутренний генератор читает text/file-инструкции с привязкой к проекту и получает зафиксированный номер задачи.
  Общий каталог прогревается при активации для поля «Модель ИИ», Memory и Git Flow без ожидания интерфейса.
  Конкурентные запросы объединяются, модель выбирается из кеша даже после истечения краткосрочного selector-кеша.
  Изменение каталога или GitHub-сессий сбрасывает снимок и обновляет открытые панели; устаревшие ответы отбрасываются.
  Пустые/ошибочные загрузки имеют два фоновых повтора; dispose снимает подписки и таймер, NotFound обновляет снимок.
  Локальные visibility/pinned/recent читаются актуально; бесплатный fallback требует точного provider/id.
  При холодном/неполном каталоге сохраняются адресные кандидаты и общий резервный поиск.
  Добавлены замеры адресного выбора, полного каталога, ответа и отмены штатной команды.
  События model-catalog разрешены output-фильтром только с debugLogging; оба пути записи проверены тестами.
  Перед Copilot staged-тексты предварительно открываются в памяти VS Code, по четыре одновременно, без вкладок.
  Подготовка ограничена пятью секундами, 32 файлами и 4 МиБ; ошибки допускают генерацию, общая отмена запрещает запуск.
  Выбранные проекты генерируются параллельно, с независимым fallback и изоляцией ошибок; очередь одного SCM сохранена.
  Результаты и raw cleanup tokens сопоставляются независимо от порядка завершения. Имена с test без учёта регистра
  исключаются только из собственного контекста, но не из штатного контекста Copilot или Kilo.
  Предварительная загрузка включает test-файлы в общих лимитах, чтобы избежать их последовательного чтения Copilot.
- Файлы:
  CHANGELOG.md
  README.md
  docs/rules/Git/Генерация_сообщений_коммитов_172.md
  docs/rules/map.md
  docs/rules/Чаты/Каталог_моделей_172.md
  src/extension.ts
  src/providers/editorPanelManager.ts
  src/providers/memoryPanelManager.ts
  src/services/aiService.ts
  src/services/gitService.ts
  src/utils/gitOverlay.ts
  src/utils/promptManagerOutput.ts
  tests/aiService.test.ts
  tests/editorPanelManager.test.ts
  tests/gitService.test.ts
  tests/gitOverlay.test.ts
  tests/promptManagerOutput.test.ts

## 171: Отправка промптов в OpenCode CLI

- Дата: 2026-11-16.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: добавлен новый интерактивный терминальный чат OpenCode с текстом задачи и файлами контекста.
- Ключевые моменты: Linux-хост, OpenCode 2.1.4+ в ветке 2, Bash shell integration, отдельный IDE-порт и session ID.
  Автостарт выключен по умолчанию; подтверждение экспорта отделено от открытия и подготовки черновика.
  Переход, Stop и расчёт времени не используют старую историю Copilot.
  IDE-порт назначается у процесса после применения коллекций окружения Claude Code; таймаут не закрывает терминал.
  Вставка подтверждается новым текстом или native-плейсхолдером без зависимости от режимов frontend терминала.
  @xterm/headless восстанавливает частичную ANSI-перерисовку и переносы; экран освобождается после подготовки.
  После каждого файла отдельно вставляется перевод строки с ожиданием отрисовки, чтобы длинный paste не удалял его.
  Поколения координатора и CLI защищают новый план от старых подтверждений; полная вставка учитывает видимое окончание.
  Терминал и сессия получают общий заголовок «Номер | Название»; штатный rename проверяется чтением session.get.
  Подтверждение ручной/автоматической доставки не ждёт rename; закрытие во время переименования не задерживает его.
- Файлы:
  CHANGELOG.md
  README.md
  docs/rules/map.md
  docs/rules/Чаты/OpenCode_CLI_171.md
  licenses/xterm-headless-LICENSE
  package.json
  package-lock.json
  src/i18n/translations.ts
  src/providers/editorPanelManager.ts
  src/services/openCodeCliService.ts
  src/types/prompt.ts
  src/utils/openCodeCli.ts
  src/utils/promptConfig.ts
  src/utils/promptExternalSync.ts
  src/webview/editor/EditorApp.tsx
  tests/editorApp.test.tsx
  tests/editorPanelManager.test.ts
  tests/openCodeCli.test.ts
  tests/openCodeCliService.test.ts
  tests/promptConfig.test.ts
  tests/promptExternalSync.test.ts

## 170: Перестановка блоков и глобальное сохранение настроек

- Дата: 2026-11-15.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: разделы обеих вкладок перемещаются; «Статусы» вынесены отдельно; список сортируется по номеру задачи.
- Ключевые моменты: порядок и виджеты сохраняются через application-настройки и Settings Sync;
  раскрытие глобально только для «Основного». Сохранены профили ширины, старые значения и обработка отказов.
  Последняя вкладка сохраняется немедленно для каждого промпта; заголовки компактны, drag-эффекты общие с виджетами.
  Совместимая cache-метка не меняется при UI-правках; повторный asset mismatch открывает данные после одной попытки обновления.
  По итогам ревью исправлены повторный перенос явного null, откат новой правки поздней ошибкой
  и рассогласование раскрытого виджета с политикой загрузки после отказа записи и внешнего update.
  Проверены 574 целевых теста, TypeScript и два сценария задержанных ответов в настоящем EditorApp через DevTools MCP.
  Начальная сортировка — «Номер задачи + Дата создания» по возрастанию; сохранённый выбор не заменяется.
  Для дополнения проверены 73 теста и настоящий SidebarApp: оба направления и восстановление выбора.
- Файлы:
  CHANGELOG.md
  README.md
  docs/rules/map.md
  docs/rules/Промпты/Сохранение_и_список_без_номера.md
  package.json
  src/constants/webview.ts
  src/i18n/translations.ts
  src/providers/editorPanelManager.ts
  src/services/stateService.ts
  src/types/messages.ts
  src/types/prompt.ts
  src/types/promptDashboardPreferences.ts
  src/types/promptEditorLayout.ts
  src/utils/promptUiSettings.ts
  src/utils/sidebarSorting.ts
  src/utils/uiSettingsPatch.ts
  src/webview/editor/EditorApp.tsx
  src/webview/editor/components/PromptDashboard.tsx
  src/webview/editor/components/SortableEditorSections.tsx
  src/webview/editor/components/StatusSelect.tsx
  src/webview/shared/DragHandleIcon.tsx
  src/webview/shared/dragPointer.ts
  src/webview/shared/sectionDragStyles.ts
  src/webview/sidebar/SidebarApp.tsx
  src/webview/sidebar/components/FilterBar.tsx
  tests/editorApp.test.tsx
  tests/editorPanelManager.test.ts
  tests/editorPromptViewState.test.ts
  tests/promptEditorLayout.test.ts
  tests/promptUiSettings.test.ts
  tests/sidebarSelection.test.ts
  tests/sidebarSorting.test.ts
  tests/sortableEditorSections.test.tsx
  tests/stateService.test.ts


## Без номера: Файл запроса для OpenAI Codex в браузере

- Дата: 2026-11-13.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: в VS Code Web, в том числе через туннель, полный текст задачи сохраняется в `task.md`
  в папке промпта и прикрепляется к новому чату Codex командой `chatgpt.addFileToThread`. Для запуска остаётся нажать «Отправить».
- Ключевые моменты: поле сообщения Codex в браузере не заполняется — публичной команды или параметра ссылки с текстом
  у Codex 26.1111.21308 нет. Файл начинается с пояснения для модели и содержит текст задачи без изменений.
  Выполнение команды не подтверждает показ файла и отправку: план не очищается. Desktop-вставка не изменена;
  при отказе команды или несохранённом промпте остаётся ручная вставка из буфера обмена.
  Файлы прикрепляются через 600 мс после `chatgpt.newChat`: Codex сбрасывает файлы, добавленные одновременно с новым чатом.
  Первый запуск в сеансе повторяет прикрепление каждые 3 с в течение 15 с: ещё не загруженная панель Codex применяет
  новый чат после файлов и сбрасывает их, а признака готовности не даёт. Повторный файл Codex не дублирует.
  Запись в буфер обмена в Web ожидается не дольше 2 секунд: браузер без фокуса окна не завершал её и останавливал запуск.
- Файлы:
    CHANGELOG.md
    README.md
    docs/rules/Чаты/Подготовка_Codex_без_номера.md
    docs/rules/map.md
    src/i18n/translations.ts
    src/providers/editorPanelManager.ts
    src/utils/codexRequestFile.ts
    tests/codexRequestFile.test.ts
    tests/editorPanelManager.test.ts

## Без номера: Начальный вид списка и ожидание запуска чата

- Дата: 2026-11-13.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: начальный список краткий, сгруппирован по статусу, отсортирован по названию по возрастанию.
  Принятие команды Copilot завершает шаг открытия; подтверждение сессии остаётся отдельным шагом.
- Ключевые моменты: сохранённые настройки вида сохраняются; Kilo Add to Context не ожидает clipboard;
  Xdotool запрещён для Web и remoteName. Автоматическая вставка OpenAI Codex в браузере ещё не исправлена.
  Проверка доверенного окна подтверждает: iframe Codex отклоняет execCommand('paste').
  Web-путь сообщает об ограничении без ложного подтверждения вставки и без ожидания desktop-команд.
- Файлы:
    CHANGELOG.md
    README.md
    docs/rules/Промпты/Сохранение_и_список_без_номера.md
    src/providers/editorPanelManager.ts
    src/types/prompt.ts
    src/utils/promptEditorBehavior.ts
    src/webview/editor/EditorApp.tsx
    src/webview/sidebar/SidebarApp.tsx
    tests/editorPanelManager.test.ts
    tests/promptEditorBehavior.test.ts
    tests/sidebarSelection.test.ts

## 169: Всплывающий просмотр промпта в списке

- Дата: 2026-11-13.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: общая карточка показывает номер задачи, название, статус и полный текст Markdown с прокруткой.
- Ключевые моменты: отдельное чтение без миграций и записей; защита UUID/архива и поздних ответов;
  оба режима списка, клавиатура, Escape, безопасное форматирование без загрузки изображений.
  Номер задачи использует основной цвет текста карточки и жирность 700 вместо приглушённого оформления.
- Файлы:
    CHANGELOG.md
    README.md
    docs/rules/map.md
    docs/rules/Промпты/Сохранение_и_список_без_номера.md
    src/i18n/translations.ts
    src/providers/sidebarProvider.ts
    src/services/storageService.ts
    src/types/messages.ts
    src/types/promptHoverPreview.ts
    src/utils/promptHoverPreview.ts
    src/webview/sidebar/PromptHoverPreview.tsx
    src/webview/sidebar/SidebarApp.tsx
    src/webview/sidebar/components/PromptHoverCard.tsx
    src/webview/sidebar/components/PromptItem.tsx
    src/webview/sidebar/promptHoverMarkdown.ts
    tests/promptHoverPreview.test.ts
    tests/sidebarProvider.test.ts
    tests/storageServiceHoverPreview.test.ts

## 168: Исправить ширину панели и сохранение

- Дата: 2026-11-13.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: форма сжимается до 300 px, а при ширине редактора меньше 632 px виджеты переходят под неё.
  Внутренние настройки сохраняются для рабочей области; позднее открытие не заменяет новые изменения.
- Ключевые моменты: профили одной и двух колонок независимы, legacy-настройки переносятся без потери пустых карт.
  Подтверждение записи приходит после её завершения; отказ не отключает обновление видимой карточки.
  Новый bootstrap использует подтверждённое состояние; Process-scroll переносится между компоновками.
  Замена HTML ожидает очередь принятых настроек и повторно проверяет актуальность запроса открытия.
  Автоматические stats не накапливаются при скрытии и не возобновляются после dispose; topology refresh сохранён.
  Перезапуск StateService/Memento в настоящем VS Code проверен; полный перезапуск интерфейса ещё не проверен.
- Файлы:
    CHANGELOG.md
    README.md
    docs/rules/map.md
    docs/rules/Промпты/Сохранение_и_список_без_номера.md
    src/providers/editorPanelManager.ts
    src/services/promptDashboardService.ts
    src/services/stateService.ts
    src/types/messages.ts
    src/types/promptDashboardPreferences.ts
    src/utils/promptDashboard.ts
    src/webview/editor/EditorApp.tsx
    src/webview/editor/components/ActionBar.tsx
    src/webview/editor/components/MultiSelect.tsx
    src/webview/editor/components/PromptDashboard.tsx
    src/webview/editor/components/TextField.tsx
    tests/editorApp.test.tsx
    tests/editorPanelManager.test.ts
    tests/promptDashboard.test.ts
    tests/promptDashboardComponent.test.tsx
    tests/promptDashboardPreferences.test.ts
    tests/promptDashboardService.test.ts
    tests/stateService.test.ts

## Без номера: Общая сборка Prompt Manager для локального VS Code и туннеля

- Дата: 2026-11-13.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: compile автоматически копирует runtime в обычную серверную папку при включённой локальной настройке.
- Ключевые моменты: физический путь сохраняет соответствие API vscode зарегистрированной установке.
  Исходные runtime-файлы резервируются один раз; отказ замены откатывает изменения.
  Зависимости, метаданные платформы и записи остальных расширений сохраняются.
  Закрепление версии отключает автообновление только Prompt Manager. После compile требуется перезагрузка окна.
- Файлы:
    CHANGELOG.md
    README.md
    package.json
    scripts/sync-tunnel-extension.mjs
    tests/syncTunnelExtension.test.ts

## Без номера: Сохранение и синхронизация списка промптов

- Дата: 2026-11-13.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: устранены ошибки сохранения, переключения и синхронизации списка;
  ручное обновление восстанавливает список из фактических папок промптов.
- Ключевые моменты: переход сохраняет последнюю принятую ревизию и отменяется при ошибке записи;
  фоновое название использует общую очередь сохранения. Файловые события, фоновое сканирование и обновления
  sidebar не публикуют устаревшие снимки. Открытие по UUID восстанавливает переименованную папку;
  локальная запись не подавляет отличающуюся запись другого окна. Кеш заменяется целым JSON.
  Регрессионные тесты используют два экземпляра хранилища с общей изолированной папкой.
  Кнопка обновления обходит оба кеша; конкурентные читатели ожидают общий проход,
  а при новых файловых событиях проход повторяется. Ошибка чтения каталога сохраняет прежний кеш.
- Файлы:
    CHANGELOG.md
    README.md
    docs/rules/map.md
    docs/rules/Промпты/Сохранение_и_список_без_номера.md
    src/extension.ts
    src/providers/editorPanelManager.ts
    src/providers/sidebarProvider.ts
    src/services/storageService.ts
    tests/editorPanelManager.test.ts
    tests/sidebarProvider.test.ts
    tests/storageServiceContextFiles.test.ts

## Без номера: Full Access при запуске Codex внутри Copilot

- Дата: 2026-11-13.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: запуск Codex из Prompt Manager создаёт и именует сессию с подтверждённым Full Access до текста задачи.
- Ключевые моменты: используется локальный Agent Host Protocol 1.1 в Linux; endpoint выбирается по текущему
  дереву процессов, общие разрешения не меняются. При ошибке автоматическая отправка отменяется, текст сохраняется.
  Запомненная модель фиксируется до открытия сессии. Локальное именование не отправляет запрос модели.
  Unix-транспорт явно использует `ws+unix`: HTTP-обёртка VS Code распознаёт `socketPath` и сохраняет IPC-маршрут.
  Регрессионная проверка покрывает обёртку, специальные символы пути/токена и безопасную диагностику отказа авторизации.
- Файлы:
    CHANGELOG.md
    README.md
    package-lock.json
    package.json
    src/extension.ts
    src/providers/editorPanelManager.ts
    src/services/copilotCodexSessionService.ts
    src/utils/agentHostEndpoint.ts
    tests/agentHostEndpoint.test.ts
    tests/copilotCodexSessionService.test.ts
    tests/editorPanelManager.test.ts

## Без номера: Нейтральное изложение документации и инструкций

- Дата: 2026-11-12.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: общая инструкция требует описывать правила и факты без ссылок на переписку
  и происхождение материала; при разрешённом обновлении такие формулировки сразу заменяются
  грамматически правильными, завершёнными по смыслу предложениями.
- Ключевые моменты: правило охватывает весь редактируемый документ, таблицы и подписи схем.
  После правки проверяются согласования, смысловые связи и полнота абзаца в контексте.
  Узкое исключение для защищённых разделов разрешает только нейтральную редактуру;
  смысл правил, полномочия, факты, технические имена и обязательная атрибуция сохраняются.
- Файлы:
    CHANGELOG.md

## Без номера: Независимые настройки режимов панели виджетов

- Дата: 2026-11-12.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: порядок и сворачивание виджетов сохраняются отдельно для одной и двух колонок.
  Переключение ширины и повторное открытие редактора восстанавливают соответствующий профиль.
- Ключевые моменты: прежние настройки используются как исходные для обоих режимов;
  единая очередь сохранения не теряет изменения разных профилей, фоновые обновления учитывают активный режим.
  Неполный кеш раскрытых секций дополняется; пустые колонки сохраняют положение и принимают перенос.
- Файлы:
    CHANGELOG.md
    README.md
    src/providers/editorPanelManager.ts
    src/services/promptDashboardService.ts
    src/services/stateService.ts
    src/types/messages.ts
    src/types/promptDashboard.ts
    src/utils/promptDashboard.ts
    src/webview/editor/EditorApp.tsx
    src/webview/editor/components/PromptDashboard.tsx
    tests/editorApp.test.tsx
    tests/editorPanelManager.test.ts
    tests/promptDashboard.test.ts
    tests/promptDashboardComponent.test.tsx
    tests/promptDashboardService.test.ts
    tests/stateService.test.ts

## Без номера: Восстановление перемещения виджетов на странице промпта

- Дата: 2026-11-10.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: устранено отбрасывание движений при смешанном вводе mouse-down → pen-move → mouse-up в VS Code:
  жест мыши дополняет pointermove совместимым mousemove, а касание и перо используют исходный pointerId.
  Исправлен также выбор места вставки в узкой панели, где колонки располагаются друг под другом.
- Ключевые моменты: движение, отпускание и отмена используют общее сопоставление источника ввода;
  касания и перо остаются привязаны к исходному указателю. Добавлены регрессионные проверки обоих сбоев.
- Файлы:
    CHANGELOG.md
    README.md
    src/webview/editor/components/PromptDashboard.tsx
    tests/promptDashboardComponent.test.tsx

## Без номера: Сохранение выбранной задачи в task-active.json

- Дата: 2026-10-20.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: открытие промпта и изменение выделения списка сохраняют номер и название текущей задачи
  вместе с идентификаторами, признаком архива и абсолютным путём к папке (`promptDirectory`) в task-active.json.
- Ключевые моменты: последовательная атомарная запись не блокирует открытие и не публикует устаревшие
  снимки; новый несохранённый промпт и пустое выделение записывают null; сохранённый номер остаётся строкой.
- Файлы:
    CHANGELOG.md
    README.md
    src/providers/editorPanelManager.ts
    src/providers/sidebarProvider.ts
    src/services/storageService.ts
    tests/editorPanelManager.test.ts
    tests/sidebarProvider.test.ts
    tests/storageServiceContextFiles.test.ts

## 167: Частичная интеграция Claude Code

- Дата: 2026-10-12.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: описан текущий неполный результат задачи 167. Новый целевой чат Claude открывает подготовленный
  текст в боковой панели через `editor.open` с `honor-preferred-location`; Agent/Plan передаются текстом, без изменения
  выбранной модели и разрешений Claude.
- Дополнение от 2026-10-20: Git Flow заменяет tracked-ветку между точной подписью 🅰️🅻🅴🅺 и | на номер задачи,
  если это не ветка промпта. Номер и настройки фиксируются до генерации; текст после разделителя и ручной commit
  сохраняются. Порядок Kilo → Copilot → внутренний генератор не меняется; SCM очищается по исходному ответу.
  Проверены положительные и отрицательные случаи, все генераторы, single/all, смена промпта и raw SCM cleanup.
- Ключевые моменты: привязка выполняется только после ручной отправки по полному UUID-маркеру нового запуска.
  Исправлен принудительный запуск editor tab: перед открытием ожидается запись preferredLocation=sidebar
  на прежнем workspace/global уровне. Пользовательские вкладки автоматически не закрываются.
  Идентификаторы сессий хранятся отдельно от Copilot в `claudeChat`; повторно открывается именно проверенная
  привязанная сессия, переименование выполняется публичным Claude Agent SDK `0.3.234`.
  Время начисляется только по доказанным финальным `turn_duration`. Неподдержанные компактация, очередь запросов
  и несколько финальных записей сохраняют прежнее время, без приблизительного расчёта.
  Автоотправка Xdotool остаётся заблокированной по безопасности даже при `autoStartChatWithXdotool: true`:
  активная вкладка и PID не подтверждают фокус поля ввода, поэтому Enter может попасть в терминал.
  Уведомление предлагает ручную отправку; разрешение на отправку без подтверждённого фокуса не получено.
  Остановка запроса выполняется вручную внутри Claude, без вызова остановки Copilot.
  Файловые API SDK поставляются отдельным ESM bundle без необязательных нативных CLI-пакетов;
  исполняемые файлы Claude остаются в установленном расширении Claude Code. Новые пользовательские настройки
  и hooks не добавляются. Поддерживается локальная рабочая область с существующими настройками
  `claudeCode.environmentVariables` и окружением процесса, включая `CLAUDE_CONFIG_DIR` и
  `CLAUDE_CODE_PROJECT_DIR_NAME`; `claudeProcessWrapper` не поддерживается и вызывает явную ошибку.
  Сквозная проверка ещё не проведена; результаты предварительных тестов не означают завершение всей задачи.
- Файлы:
    CHANGELOG.md
    README.md
    package-lock.json
    package.json
    scripts/claude-session-sdk.mjs
    src/extension.ts
    src/i18n/translations.ts
    src/providers/editorPanelManager.ts
    src/services/claudeChatSessionService.ts
    src/services/storageService.ts
    src/types/claudeChat.ts
    src/types/prompt.ts
    src/utils/claudeChat.ts
    src/utils/gitOverlay.ts
    src/utils/promptConfig.ts
    src/webview/editor/EditorApp.tsx
    tests/chatLaunchOpenStepLabel.test.ts
    tests/claudeChat.test.ts
    tests/claudeChatSessionService.test.ts
    tests/editorApp.test.tsx
    tests/editorPanelManager.test.ts
    tests/gitOverlay.test.ts
    tests/promptConfig.test.ts
    tests/promptExternalSync.test.ts
    tests/storageServiceContextFiles.test.ts

## Без номера: Исправления обновления виджетов после оптимизации CPU

- Дата: 2026-09-29.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: список изменённых файлов снова обновляется автоматически, очередь обновлений не теряется,
  прогресс догоняется при показе вкладки, а поиск конфигураций в корне проекта учитывает шаблоны и ссылки.
- Ключевые моменты: фоновые расчёты ограничены по частоте, служебные пути исключены, события во время
  расчёта объединяются. Поиск не обходит вложенные каталоги. После сборки требуется перезагрузка окна.
- Файлы:
    CHANGELOG.md
    README.md
    src/providers/editorPanelManager.ts
    src/services/dockerComposeDiscoveryService.ts
    src/utils/dockerComposeDiscovery.ts
    tests/dockerComposeDiscovery.test.ts
    tests/dockerComposeDiscoveryService.test.ts
    tests/editorPanelManager.test.ts

## Без номера: Сохранение положительного времени реализации

- Дата: 2026-09-15.
- Автор: alek@atlcom.ru.
- Ветка: master.
- Что сделано: сохранение промпта больше не обнуляет ранее записанное положительное время реализации.
- Ключевые моменты: защита читает актуальную конфигурацию даже при устаревшем снимке редактора,
  работает после переименования и архивирования и не начисляет сохранённое время повторно.
- Файлы:
    CHANGELOG.md
    README.md
    src/services/storageService.ts
    tests/storageServiceContextFiles.test.ts

## 164: Очистка Source Control после переноса commit message

- Дата: 2026-09-14.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: после переноса внешнего сообщения в поля Git Flow совпадающее поле Source Control
  очищается, а новый пользовательский текст сохраняется.
- Ключевые моменты: источник Kilo/Copilot отслеживается отдельно от внутреннего резервного способа;
  webview накапливает concurrent tokens и подтверждает их после React commit; очистка использует одноразовый
  token, exact repository wrapper и точный raw SCM input; недоставленные tokens удаляются по TTL.
- Файлы:
    CHANGELOG.md
    README.md
    src/providers/editorPanelManager.ts
    src/services/gitService.ts
    src/types/messages.ts
    src/webview/editor/EditorApp.tsx
    tests/editorApp.test.tsx
    tests/editorPanelManager.test.ts
    tests/gitService.test.ts

## Без номера: Исправить бесконечную генерацию названия

- Дата: 2026-09-05.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: автоматическое создание названия теперь корректно завершается в актуальном окне промпта после
  его повторного открытия или переименования.
- Ключевые моменты: завершающее состояние отправляется независимо от полного обновления, а отложенное открытие
  сверяется с текущим состоянием фоновой генерации.
- Файлы:
    CHANGELOG.md
    README.md
    src/providers/editorPanelManager.ts
    src/utils/promptSaveFeedback.ts
    tests/editorPanelManager.test.ts
    tests/promptSaveFeedback.test.ts

## Без номера: Защищённая схема project.instructions.md

- Дата: 2026-09-04.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Общая инструкция теперь разрешает обновлять только отдельную секцию актуальной схемы проекта,
  а все пользовательские разделы сохраняет без изменений и не ограничивает их размер.
- Ключевые моменты: Управляемая секция ограничена уникальными маркерами, 300 строками и 30 000 кодовых точек
  Unicode; первое создание и последующие обновления выполняются условными атомарными патчами; повреждённые
  границы, параллельные изменения и прямой запрет пользователя останавливают запись; журнал изменений больше
  не загружается целиком как постоянный контекст; записи независимых задач могут добавляться параллельно и
  должны сохраняться без перезаписи, а конфликтом считается только несовместимое изменение одной записи.
- Файлы:
  CHANGELOG.md
  share/general.instructions.md

## 164: В виджете "Ветки проектов" в раскрытом списке файлов

- Дата: 2026-08-28.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Счетчики измененных строк перестали исчезать во время фоновых обновлений, фильтр
  «Запущены» больше не показывает остановленные контейнеры и незапущенные сервисы, а Git Flow сначала
  получает сообщение коммита через Kilo Code.
- Ключевые моменты: Последние подтвержденные счетчики сохраняются до свежего расчета; error payload
  останавливает автоматический retry; измененные workspace-only строки обновляются точечно; collapse race
  получает terminal response; raw created остается остановленным; Compose-группы, действия и общая сводка
  используют одинаковые активные состояния; Kilo Code получает точный `rootUri`, генераторы одного
  repository сериализованы по нормализованному root, расширение явно активируется до command discovery,
  общий deadline 75 секунд охватывает activation, nested Git discovery и command, одинаковый результат
  определяется через очищенный SCM sentinel, пустая ошибка восстанавливает draft, latest request переживает
  snapshot cleanup, а stale webview response не меняет commit textarea. После сборки нужен reload окна VS Code.
- Файлы:
  CHANGELOG.md
  README.md
  src/providers/editorPanelManager.ts
  src/services/dockerContainersService.ts
  src/services/gitService.ts
  src/services/promptDashboardService.ts
  src/types/git.ts
  src/types/messages.ts
  src/utils/promptDashboard.ts
  src/webview/editor/EditorApp.tsx
  src/webview/editor/components/PromptDashboard.tsx
  tests/dockerContainersService.test.ts
  tests/editorApp.test.tsx
  tests/editorPanelManager.test.ts
  tests/gitService.test.ts
  tests/promptDashboard.test.ts
  tests/promptDashboardComponent.test.tsx
  tests/promptDashboardService.test.ts

## 163: В виджете "Ветки проектов" в списке выбора веток нужно у

- Дата: 2026-07-26.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В индивидуальных списках виджета `Ветки проектов` существующая ветка промпта теперь получает понятную подпись `промпт, есть`, а отсутствующая ветка сохраняет прежнюю подпись `промпт`.
- Ключевые моменты: Наличие ветки определяется только по проектному признаку `exists`, доступность переключения и создание отсутствующей ветки не изменяются, общий список `Для всех` сохраняет формат `ветка (N/M)`, а проверки покрывают существующую, отсутствующую, недоступную и одновременно текущую ветку промпта.
- Файлы:
  CHANGELOG.md
  README.md
  src/webview/editor/components/PromptDashboard.tsx
  tests/promptDashboardComponent.test.tsx

## 162: Добавить колонку и экспорт Excel

- Дата: 2026-07-26.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В последней таблице статистики добавлено отдельное время «На разное», текущую отфильтрованную и отсортированную таблицу теперь можно сохранить в настоящий файл Excel, а все восемь колонок умещаются по ширине страницы благодаря компактным отступам и сокращению длинных названий.
- Ключевые моменты: Неучтённое время берётся из `timeSpentUntracked` или дневной записи выбранного периода и продолжает входить в общий итог; XLSX получает восемь колонок и итоговую строку в текущем порядке строк; экранная таблица использует фиксированные доли колонок суммарно на 100%, оставляет 30% ширины названию и показывает его полный текст в подсказке; текст Excel сохраняется без выполнения формул; создание книги выполняется только после выбора файла; большие входные сообщения ограничиваются допустимыми размерами; существующие HTML/Markdown-экспорты не изменены.
- Файлы:
  CHANGELOG.md
  README.md
  package-lock.json
  package.json
  src/i18n/translations.ts
  src/providers/statisticsPanelManager.ts
  src/services/storageService.ts
  src/types/messages.ts
  src/types/prompt.ts
  src/utils/statisticsTable.ts
  src/utils/statisticsXlsxExport.ts
  src/webview/statistics/StatisticsApp.tsx
  tests/statisticsPanelManager.test.ts
  tests/statisticsXlsxExport.test.ts
  tests/storageServiceStatistics.test.ts

## 161: Отчёты, автосохранение и обновление времени

- Дата: 2026-07-22.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Отчёты статистики показывают фактические часы и выбранный период, длинные значения остаются внутри адаптивных карточек HTML, новые промпты получают последние настройки запуска чата, а время в активных промптах обновляется после сохранения.
- Ключевые моменты: Явный ноль часов сохраняет режим без часов и стоимости; пустое поле при выбранном периоде использует фактическое дневное время после текущего отбора по дате последнего изменения; строки без дневной истории периода исключаются; карточки метаданных используют более широкую адаптивную сетку, допускают сжатие и перенос непрерывных значений; фоновые записи времени выполняются последовательно и после завершения обновляют только видимый блок активности с объединением частых сохранений.
- Файлы:
  CHANGELOG.md
  README.md
  src/providers/editorPanelManager.ts
  src/providers/statisticsPanelManager.ts
  src/services/promptDashboardService.ts
  src/services/storageService.ts
  src/types/messages.ts
  src/utils/statisticsDocumentTemplate.ts
  src/utils/statisticsExport.ts
  src/webview/statistics/StatisticsApp.tsx
  tests/editorPanelManager.test.ts
  tests/statisticsExport.test.ts
  tests/storageServiceStatistics.test.ts

## 160: Рефакторинг UI Docker контейнеров

- Дата: 2026-07-21.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В таблице контейнеров действия перенесены в компактное меню, исправлено надежное открытие этого меню и добавлена заметная реакция пунктов на наведение и нажатие; все карточки теперь сворачиваются до строки состояния, а показатели CPU, RAM и сети в списке показываются тремя небольшими графиками только после раскрытия строки.
- Ключевые моменты: Меню закрывается по фактическому уходу фокуса или внешнему нажатию и не схлопывается при переводе фокуса на свои пункты; интерактивные состояния используют системные цвета VS Code и не применяются к недоступным командам; существующие команды и их отдельные индикаторы выполнения сохранены через общие описания действий; состояния карточек используют прежнее хранилище раскрытых элементов; обновление показателей работает только для видимых раскрытых блоков.
- Файлы:
  CHANGELOG.md
  README.md
  src/webview/editor/components/PromptDashboard.tsx
  tests/promptDashboardComponent.test.tsx

## 158: Виджет ToDo: ссылки на строки

- Дата: 2026-06-29.
- Автор: alek.
- Ветка: master.
- Что сделано: На странице промпта добавлен виджет `ToDo`, который сканирует выбранные проекты рабочей области и показывает строки с `todo` или `//?!?`.
- Ключевые моменты: Добавлен bounded scanner с учетом ignore/exclude правил, новый widget kind/section `todos` в Prompt Dashboard, payload с группировкой `project -> file type -> file -> line`, persisted фильтры типов файлов и поиска в webview, а также host message `promptDashboardOpenTodoMarker`, который открывает project-relative файл на нужной строке через VS Code editor API. Виджет обновляется через обычный dashboard refresh, ручной refresh карточки и file-event reactive path, если секция видима.
- Файлы:
  CHANGELOG.md
  README.md
  src/extension.ts
  src/providers/editorPanelManager.ts
  src/services/index.ts
  src/services/promptDashboardService.ts
  src/services/todoScannerService.ts
  src/types/messages.ts
  src/types/promptDashboard.ts
  src/utils/promptDashboard.ts
  src/utils/promptDashboardTodos.ts
  src/webview/editor/EditorApp.tsx
  src/webview/editor/components/PromptDashboard.tsx
  tests/editorPanelManager.test.ts
  tests/promptDashboardComponent.test.tsx
  tests/promptDashboardService.test.ts
  tests/promptDashboardTodos.test.ts

## 156: Пункт «Не изменять» в поле Модель ИИ

- Дата: 2026-06-11.
- Автор: alek.
- Ветка: master.
- Что сделано: В поле `Модель ИИ` добавлен первым пункт «Не изменять». При его выборе запуск чата не меняет уже выбранную в чате модель.
- Ключевые моменты: Добавлен sentinel `KEEP_CURRENT_CHAT_MODEL = 'keep-current-model'` и helper `isKeepCurrentChatModel` в `constants/ai.ts`. При `prompt.model === sentinel` `EditorPanelManager.startChat` пропускает блок применения модели (`resolveChatOpenModelSelector` / `forcePersistChatCurrentLanguageModel` / `tryApplyChatModelSafely` не вызываются), а `buildChatMessage` не добавляет `Preferred model`. В UI sentinel показывается локализованной меткой (`editor.aiModelKeep`) в select редактора, боковой панели и трекере; `buildPromptModelOptions` не добавляет sentinel как реальную модель. Пункт `Автоматически` (пустое значение) сохранён.
- Файлы:
  CHANGELOG.md
  src/constants/ai.ts
  src/i18n/translations.ts
  src/providers/editorPanelManager.ts
  src/utils/chatMessageBuilder.ts
  src/webview/editor/EditorApp.tsx
  src/webview/sidebar/components/PromptItem.tsx
  src/webview/tracker/TrackerApp.tsx
  tests/chatMessageBuilder.test.ts
  tests/editorApp.test.tsx

## 155: Скрытые разделы провайдеров и session-scoped модели в поле Модель ИИ

- Дата: 2026-06-11.
- Автор: alek.
- Ветка: master.
- Что сделано: В поле `Модель ИИ` теперь корректно скрываются модели, привязанные к отдельному типу чат-сессии (`copilotcli`, `claude-code`), модели с целиком скрытым разделом провайдера, и выбирается правильная `state.vscdb`.
- Ключевые моменты: Диагностика через runtime-логи показала главную причину: `vscode.lm.selectChatModels()` возвращает session-bound модели провайдеров `copilotcli`/`claude-code` (у них в кэше `targetChatSessionType`), но в публичном API этого поля нет и у них пустой `identifier`, поэтому они протекали как bare-id (`claude-sonnet-4.6`) и не совпадали со скрытыми `copilot/...`. Добавлен `getSessionScopedModelKeys(dbPath)` — строит набор `vendor/id` для записей кэша с `targetChatSessionType`, и `isSessionScopedLanguageModel` отсеивает такие live-модели до фильтра hidden (по vendor+id, чтобы copilot `claude-opus-4.8` оставался, а claude-code `claude-opus-4.8` убирался). Кроме того: (1) `resolveStateDbPath` выбирает БД с реальным `chatModelVisibility` (вкл. per-profile, tie-break по mtime), чтение sqlite стало `-readonly` с timeout 4с (фикс зависания на WAL-locked БД); (2) нормализация разделителей версий (`.`/`_` → `-`) для сопоставления с дефисными скрытыми id.
- Файлы:
  CHANGELOG.md
  src/services/aiService.ts
  tests/aiService.test.ts

## 154: Custom Endpoint модели в поле Модель ИИ

- Дата: 2026-06-10.
- Автор: alek.
- Ветка: master.
- Что сделано: Исправлен user-facing каталог моделей в поле `Модель ИИ`, чтобы Prompt Manager показывал не только Copilot-модели, но и Custom Endpoint модели из текущего каталога VS Code, включая Tokenator.
- Ключевые моменты: Корневая причина была в том, что `AiService` собирал список и chat-start resolve path только через selector `{ vendor: 'copilot' }`, поэтому модели `customendpoint/...` не попадали в dropdown и могли терять свой полный identifier. После этого user-facing picker был дополнительно скорректирован по состоянию `chatModelVisibility.hiddenModels`: hidden ids индексируются как `vendor/provider/model` и `vendor/model`, фильтр применяется к live-моделям и cached entries, а Custom Endpoint identifiers восстанавливаются из `chat.cachedLanguageModels.v2`, если публичный LM API вернул только bare `id` или временно не вернул саму модель. Итоговый dropdown повторяет placement Copilot Chat picker (`pinned/current/recent/featured` плюс remaining visible entries с тем же dedupe), а не разворачивает полный каталог в плоский список. Webview больше не добавляет скрытую сохраненную модель обратно через fallback текущего значения после загрузки каталога. В итоге prompt-page picker показывает только тот же видимый curated список, сохраняет full identifier для cross-vendor моделей и использует тот же каталог при старте чата.
- Файлы:
  CHANGELOG.md
  README.md
  src/services/aiService.ts
  src/webview/editor/EditorApp.tsx
  tests/aiService.test.ts
  tests/editorApp.test.tsx

## 152: Внешние чаты и автостарт Xdotool

- Дата: 2026-06-05.
- Автор: alek.
- Ветка: master.
- Что сделано: На странице промпта для целевого чата `Kilo Code` и `OpenAI Codex` скрываются поля модели ИИ и режима чата, а вместо них показывается флаг `Автостарт чата через Xdotool`. Автостарт сохраняется в `config.json` конкретного промпта и используется при запуске внешнего чата.
- Ключевые моменты: Глобальные настройки `Auto Send With Xdotool` удалены из manifest; Kilo/Codex fallback больше не наследует workspace settings и проверяет только prompt-level флаг. Для внешних чатов скрытая Copilot-модель больше не добавляется в chat context как `Preferred model`.
- Файлы:
  CHANGELOG.md
  README.md
  package.json
  src/i18n/translations.ts
  src/providers/editorPanelManager.ts
  src/types/prompt.ts
  src/utils/chatMessageBuilder.ts
  src/utils/promptConfig.ts
  src/utils/promptExternalSync.ts
  src/webview/editor/EditorApp.tsx
  tests/chatMessageBuilder.test.ts
  tests/editorPanelManager.test.ts
  tests/promptConfig.test.ts
  tests/promptExternalSync.test.ts

## 151: В виджете "Docker контейнеры" при манипуляции с

- Дата: 2026-06-02.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлена обработка параллельных действий в виджете `Docker контейнеры`: button-level loaders теперь хранятся отдельно от общего dashboard busy-state и могут отображаться сразу на нескольких Docker-кнопках, а widget refresh-сообщения от Docker request id принимаются даже при наличии другого активного dashboard request.
- Ключевые моменты: Docker action flow в `EditorApp` больше не перезаписывает единый `promptDashboardRequestIdRef`, поэтому несколько быстрых start/stop/restart/compose-команд не теряют ранние refresh payloads; `PromptDashboard` получил отдельный `dockerBusyAction` и проверяет newline-packed список Docker busy keys без влияния на Git/AI/status loaders.
- Файлы:
  CHANGELOG.md
  src/webview/editor/EditorApp.tsx
  src/webview/editor/components/PromptDashboard.tsx
  tests/promptDashboardComponent.test.tsx

## 150: Не формировать файлы при отключенной памяти

- Дата: 2026-06-01.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: При старте чата добавлена runtime-проверка текущих настроек памяти истории и codemap-инструкций, поэтому при выключенных `promptManager.memory.enabled` и `promptManager.codemap.enabled` расширение больше не генерирует session/codemap instruction files и не подцепляет stale `codemap.instructions.md` в chat context.
- Ключевые моменты: Баг возникал из-за того, что `EditorPanelManager.startChat` ориентировался только на наличие сервисов, а `buildChatContextFiles()` безусловно прикладывал существующий `chat-memory/codemap.instructions.md`; теперь оба пути учитывают актуальные runtime-настройки, что сохраняет корректное поведение даже после переключения настроек без перезагрузки окна. Регрессионный тест фиксирует отсутствие prepare/attach path при выключенных флагах.
- Файлы:
  CHANGELOG.md
  README.md
  src/providers/editorPanelManager.ts
  src/utils/chatContextFiles.ts
  tests/editorPanelManager.test.ts

## 149: Добавить переключатель ИИ и памяти

- Дата: 2026-06-01.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Добавлен глобальный флаг `promptManager.ai.enabled` с выключенным по умолчанию состоянием для внутренних AI-функций Prompt Manager; при выключенном флаге расширение больше не выполняет встроенные AI-запросы для генерации полей промпта, отчетов, анализа истории памяти, codemap-очередей и voice post-correction. Также значения по умолчанию для `promptManager.memory.enabled` и `promptManager.codemap.enabled` переведены в `false`, чтобы память истории и инструкции были opt-in.
- Ключевые моменты: Общий gate вынесен в `aiSettingsConfig`, центральный AI path `AiService` завершает внутренние AI-flow без LM-запроса, а обходные пути в `MemoryAnalyzerService`, `CodeMapOrchestratorService` и `PromptVoicePostCorrectionService` дополнительно обрезаны отдельно; ручные AI-действия редактора теперь показывают явную ошибку вместо ложного fallback-результата, а defaults памяти и codemap выровнены между manifest и runtime config constants.
- Файлы:
  CHANGELOG.md
  README.md
  package.json
  src/codemap/codeMapConfig.ts
  src/codemap/codeMapOrchestratorService.ts
  src/providers/editorPanelManager.ts
  src/services/aiService.ts
  src/services/aiSettingsConfig.ts
  src/services/memoryAnalyzerService.ts
  src/services/promptVoice/promptVoicePostCorrectionService.ts
  src/types/memory.ts
  tests/aiService.test.ts
  tests/aiSettingsConfig.test.ts
  tests/codeMapConfig.test.ts
  tests/instructionsPanelSettings.test.ts
  tests/memorySettingsConfig.test.ts
  tests/memorySettingsPanel.test.ts

## Без номера: Дублирование webview-вкладок и медленное сохранение

- Дата: 2026-06-01.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлено восстановление singleton prompt editor после reload VS Code: расширение теперь регистрирует serializer для `promptManager.editor`, принимает восстановленную webview обратно в `EditorPanelManager`, переиспользует её вместо создания второй вкладки и восстанавливает нужный промпт по persisted identity из webview state.
- Ключевые моменты: Корневой баг возникал из-за того, что VS Code мог восстановить старую webview-вкладку, а extension без `registerWebviewPanelSerializer` не брал её под управление и параллельно открывал новый singleton editor; в итоге одна вкладка была «живая», а старая оставалась stale и могла зависать на сохранении. Теперь `EditorApp` сохраняет `prompt id/promptUuid` в persisted webview state, `EditorPanelManager.revivePromptEditorPanel()` принимает restored panel, reuse-path принудительно делает новый boot cycle, если у панели ещё нет актуального host boot id, а регрессионный тест фиксирует сценарий без создания второй editor panel.
- Файлы:
  CHANGELOG.md
  README.md
  package.json
  src/extension.ts
  src/providers/editorPanelManager.ts
  src/webview/editor/EditorApp.tsx
  tests/editorPanelManager.test.ts

## 143: Краткое эффектное описание расширения

- Дата: 2026-05-31.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: README сокращён и переписан в короткий двуязычный marketplace-first формат с сильным hero-блоком, быстрым объяснением ценности, компактным visual tour, коротким quick start и минимально достаточными требованиями.
- Ключевые моменты: README больше не дублирует длинный changelog внутри страницы, не держит ручной version badge и не использует сломанный contents; первый экран теперь продаёт четыре главных differentiator-а расширения — repo-native prompt workflow, запуск Copilot из сохранённого контекста, Git-aware execution и Project Memory; для витрины используются существующие hero/sidebar/editor/memory assets без разрастания страницы.
- Файлы:
  CHANGELOG.md
  README.md

## 144: Ускорение виджета Ветки проектов

- Дата: 2026-05-31.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Ускорен виджет `Ветки проектов`: shared refresh секции `projects` теперь переиспользует уже собранные строки выбранных prompt-проектов и догружает Git snapshot только для отсутствующих workspace-репозиториев, а post-action AI follow-up после `Получить` и `Переключить` больше не запускает второй targeted refresh сразу после `reactive-branches` repaint; дополнительно локально выбранная, но ещё не применённая ветка больше не сбрасывается при refresh и после возврата из режима `Показать все`.
- Ключевые моменты: `PromptDashboardService.loadBranchWidgetProjectsData()` принимает уже гидратированные prompt-project summaries и собирает `branchProjects` из них плюс только недостающих workspace-проектов, чтобы не повторять selected snapshot при расширении branch widget до `Показать все`; `analyzeParallelReview()` получил safe reuse-path `skipProjectsRefresh`, а `EditorPanelManager` использует его после branch switch/pull flows, поэтому быстрый repaint строк и фоновый AI review больше не дублируют один и тот же targeted Git refresh; `PromptDashboard` теперь reconcile-ит локальные branch drafts по полному branch scope вместо одних selected rows, поэтому refresh не теряет workspace-only выбор до фактического подтверждения новой current branch.
- Файлы:
  CHANGELOG.md
  README.md
  src/webview/editor/components/PromptDashboard.tsx
  src/providers/editorPanelManager.ts
  src/services/promptDashboardService.ts
  tests/promptDashboardComponent.test.tsx
  tests/editorPanelManager.test.ts
  tests/promptDashboardService.test.ts

## 141: Зависание страницы и дубликаты

- Дата: 2026-05-30.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлена стабильность singleton prompt editor и dashboard-обновлений: повторное открытие уже видимого промпта теперь переводит editor webview на новый boot cycle с точным versioned `prompt(open)` payload на следующем `ready`, а dashboard snapshot/widget сообщения перестали теряться после reused snapshot, если поздний payload всё ещё относится к текущему промпту и для него нет более нового активного request.
- Ключевые моменты: `EditorPanelManager` хранит pending ready prompt payload для rebooted panel и использует новый `bootId` при повторном открытии того же prompt, чтобы stale retained webview не зависал и не вел в дублирующую frozen вкладку; `promptDashboard` util-слой получил request-acceptance fallback для late same-prompt snapshot/widget payloads без активного нового request, а `EditorApp` логирует и применяет такие сообщения вместо прежнего жёсткого drop по `requestId` mismatch.
- Файлы:
  CHANGELOG.md
  README.md
  src/providers/editorPanelManager.ts
  src/utils/promptDashboard.ts
  src/webview/editor/EditorApp.tsx
  tests/editorPanelManager.test.ts
  tests/promptDashboard.test.ts

## 140: Убрать лимит в виджете активных промптов

- Дата: 2026-05-29.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В виджете `Активные промпты` снято UI-ограничение на четыре строки в каждой группе активности, поэтому секции `Сегодня` и предыдущего активного дня теперь показывают все подходящие промпты без внутреннего усечения.
- Ключевые моменты: Лимит находился только в `PromptDashboard.tsx` и не затрагивал `PromptDashboardService`, который уже отдаёт полные `today/yesterday` массивы; добавлены component regression tests, которые фиксируют видимость пятой строки для обеих групп и защищают от возврата `slice(0, 4)`.
- Файлы:
  CHANGELOG.md
  README.md
  src/webview/editor/components/PromptDashboard.tsx
  tests/promptDashboardComponent.test.tsx

## 138: Показывать ошибку при получении опережающих файлов

- Дата: 2026-05-20.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В виджете `Ветки проектов` ошибка действия `Получить` для опережающих upstream-изменений теперь сохраняется на уровне строки проекта и показывается под тем же проектом отдельной карточкой `Ошибка получения опережающих файлов` вместо пропажи после refresh.
- Ключевые моменты: `PromptDashboardService` хранит pull-action ошибки отдельно от branch-switch ошибок в scope-local map и подмешивает их в `PromptDashboardProjectSummary` через `decorateProjectsData()`, поэтому shared cache остаётся чистым; `PromptDashboard` рендерит отдельный inline error block с собственным заголовком для pull failure, а host flow `promptDashboardPullProject` по-прежнему делает widget-first refresh, чтобы ошибка приезжала через snapshot, а не через общий editor notice.
- Файлы:
  CHANGELOG.md
  README.md
  src/services/promptDashboardService.ts
  src/types/promptDashboard.ts
  src/webview/editor/components/PromptDashboard.tsx
  tests/editorPanelManager.test.ts
  tests/promptDashboard.test.ts
  tests/promptDashboardComponent.test.tsx
  tests/promptDashboardService.test.ts

## 137: Показать ветки всех авторов

- Дата: 2026-05-20.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Виджет `Параллельные ветки` перестал ограничиваться локальными cleanup-ветками и теперь показывает дополнительные ветки всех авторов из локальных head и уже fetched remote refs, сохраняет реальные Git ref для lazy hydration и открытия diff, а итоговый граф переделан в inline horizontal lane view прямо в строках веток, чтобы показывать ahead/behind без наложения на список и без смены цвета после раскрытия строки.
- Ключевые моменты: `GitService` теперь формирует отдельный список `parallelBranchCandidates` из локальных и remote веток без смешивания с Git Flow cleanup semantics; `PromptDashboardService` использует реальные ref и lightweight `ahead/behind` при display/details hydration параллельных веток; `PromptDashboard` рисует row-based lane graph с разной длиной сегментов по `ahead` и `behind`, держит цвет lane по типу ветки, а conflict state выводит отдельными row indicators, поэтому remote-only ветки остаются рабочими и визуально стабильными и после раскрытия.
- Файлы:
  CHANGELOG.md
  README.md
  src/services/gitService.ts
  src/services/promptDashboardService.ts
  src/types/git.ts
  src/webview/editor/components/PromptDashboard.tsx
  tests/gitService.test.ts
  tests/promptDashboardComponent.test.tsx
  tests/promptDashboardService.test.ts

## 136: Красная рамка для несоответствующих веток проектов

- Дата: 2026-05-19.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В виджете `Ветки проектов` добавлена строгая визуальная индикация несоответствия ветке промпта: если проект выбран в промпте, у промпта задана Git-ветка и текущая ветка проекта не равна `prompt.branch`, select выбора ветки получает красную рамку.
- Ключевые моменты: `PromptDashboardService` теперь вычисляет явный `hasPromptBranchMismatch` только для проектов из `prompt.projects`, поэтому даже в режиме `Показать все` workspace-only строки не подсвечиваются; `PromptDashboard` применяет красный border только к select ветки и не меняет текущую логику Git Flow/start-chat preflight; добавлены focused regression tests на summary-state и SSR-render branch select.
- Файлы:
  CHANGELOG.md
  README.md
  src/services/promptDashboardService.ts
  src/types/promptDashboard.ts
  src/webview/editor/components/PromptDashboard.tsx
  tests/promptDashboard.test.ts
  tests/promptDashboardComponent.test.tsx
  tests/promptDashboardService.test.ts

## 134: Поиск по файлам и сохранение состояния

- Дата: 2026-05-15.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В sidebar-поиск добавлен runtime-only полнотекстовый корпус по `plan.md`, `report.txt` и содержимому выбранного HTTP examples файла, а сохранение раскрытых секций редактора переведено на сериализованные мутации общей карты editor view state, чтобы блоки вроде `Файлы` не схлопывались после сохранения и переключения между промптами.
- Ключевые моменты: `StorageService` теперь строит `sidebarSearchText` при чтении/сохранении prompt config, обновляет кэш prompt list при изменениях `plan.md` и `report.txt`, и не записывает runtime поля обратно в `config.json`; `SidebarApp` ищет по этому корпусу без чтения файлов на каждый ввод; `StateService` сериализует `savePromptEditorViewState` и `migratePromptEditorViewState`, поэтому конкурирующие async write-path больше не теряют состояние других prompt sections; добавлены focused regression tests на sidebar search corpus и на lost-update сценарий editor view state.
- Файлы:
  CHANGELOG.md
  README.md
  src/services/stateService.ts
  src/services/storageService.ts
  src/types/prompt.ts
  src/webview/sidebar/SidebarApp.tsx
  tests/sidebarArchiveSearch.test.ts
  tests/stateService.test.ts
  tests/storageServiceSidebarSearch.test.ts

## 133: Зависание при создании MR/PR для всех

- Дата: 2026-05-14.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлено зависание шага 4 окна Git Flow при действии `Создать MR/PR для всех проектов`; manager теперь помнит актуальный panel `postMessage` callback для overlay-сессии и при сбое reread после создания MR/PR переиспользует последний cached snapshot с optimistic review request.
- Ключевые моменты: `EditorPanelManager` на каждом `handleMessage` обновляет history callback-ов активной Git Overlay session, поэтому reread и fallback больше не теряют текущую панель; overlay session теперь хранит `lastSnapshot`, lazy other-project refresh поддерживает его в актуальном состоянии, а bulk/single create-review-request path при ошибке reread публикует cached `gitOverlaySnapshot` с наложенными review request-данными вместо вечного loader; добавлен focused regression test на fallback cached snapshot после сбоя reread, README/CHANGELOG и project feature memory обновлены.
- Файлы:
  .github/instructions/changelog.instructions.md
  .vscode/prompt-manager/chat-memory/feature.instructions.md
  CHANGELOG.md
  README.md
  src/providers/editorPanelManager.ts
  tests/editorPanelManager.test.ts

## 132: Кнопки коммита сразу в загрузке

- Дата: 2026-05-13.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлено залипание loading-состояния у кнопок коммита на шаге 2 окна Git Flow после повторного открытия overlay; свежий snapshot теперь умеет отбрасывать устаревшие tracked commit-request, если коммит уже фактически завершён или старый pending-запрос очевидно устарел.
- Ключевые моменты: `EditorApp` получил helper `shouldPruneGitOverlayTrackedRequest()` и snapshot-side pruning для stale commit-request без вмешательства в актуальные in-flight операции; это не даёт шагу 2 наследовать ложный loading из предыдущей сессии overlay, но сохраняет реальный loading для свежих запросов; добавлены focused regression tests на чистый snapshot, недавний dirty snapshot и aged-out dirty snapshot, обновлены README/CHANGELOG и project memory note.
- Файлы:
  .github/instructions/changelog.instructions.md
  .vscode/prompt-manager/chat-memory/feature.instructions.md
  CHANGELOG.md
  README.md
  src/webview/editor/EditorApp.tsx
  tests/editorApp.test.tsx

## 131: Не учитывать время при статусе «Закрыт»

- Дата: 2026-05-13.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Закрытые промпты больше не получают автоматически вычисляемое `implementing`-время из background chat-session refresh, silent/manual recalc или позднего завершения чата; при этом ручная правка `Misc time` сохранена.
- Ключевые моменты: `EditorPanelManager` теперь замораживает derived implementing-time и не уводит prompt из `closed`, если поздний tracked completion или refresh приходит уже после закрытия; `EditorApp` перестал запускать silent/manual `recalcImplementingTime` для `closed`, а `TimerDisplay` скрывает кнопку пересчёта для закрытых промптов; добавлены focused regression tests на bucket-логику, host completion/recalc path и editor/UI guard.
- Файлы:
  src/providers/editorPanelManager.ts
  src/webview/editor/EditorApp.tsx
  src/webview/editor/components/TimerDisplay.tsx
  tests/editorPanelManager.test.ts
  tests/editorApp.test.tsx
  tests/timeTrackingService.test.ts
  README.md
  CHANGELOG.md
  .vscode/prompt-manager/chat-memory/feature.instructions.md

## 129: Автовыделение нового пункта

- Дата: 2026-05-12.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлено автовыделение нового промпта в sidebar после нажатия `+ Новый`, когда открыта страница другого промпта; промежуточные refresh списка больше не могут перевести выделение на посторонний prompt до фактического сохранения нового черновика.
- Ключевые моменты: `SidebarApp` больше не вычисляет новый selected id по `первому id вне baseline`; optimistic row `__new__` захватывает стабильный `promptUuid` из host-события `promptSaving` и переключается на реальный saved prompt только после точного совпадения UUID в обновлённом списке; `sidebarSelection` util покрыт регрессионными тестами на сохранение optimistic selection, захват `promptUuid` и точный remap только на соответствующий persisted draft.
- Файлы: src/webview/sidebar/SidebarApp.tsx, src/utils/sidebarSelection.ts, tests/sidebarSelection.test.ts, README.md, CHANGELOG.md, .vscode/prompt-manager/chat-memory/feature.instructions.md.

## 130: Сброс скролла в поле «Результат работы»

- Дата: 2026-05-12.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлен сброс скролла страницы редактора промпта и мерцание Process tab при наборе текста в блоке `Отчет` -> `Результат работы`; длинный отчет больше не возвращает страницу в начало из-за mid-edit autosave и не триггерит полный redraw промпта на каждом нажатии клавиши.
- Ключевые моменты: `RichTextEditor` получил режим blur-commit, где `report` changes остаются локальными во время ввода и отдаются наружу только после blur/явных действий; `EditorApp` перевёл поле `report` на этот режим, откладывает любой уже поставленный autosave, пока inline report editor держит focus или локальный draft, и больше не оставляет prompt в ложном dirty loop, когда save response возвращает тот же report; узкая проверка выполняется через `npm run test:compile && node --test out-tests/tests/editorApp.test.js out-tests/tests/richTextEditor.test.js`, а финальная сборка проходит через проектный compile script.
- Файлы: src/webview/editor/components/RichTextEditor.tsx, src/webview/editor/EditorApp.tsx, CHANGELOG.md, .github/instructions/changelog.instructions.md, .vscode/prompt-manager/chat-memory/feature.instructions.md.

## 128: Git Flow refresh and dashboard widget controls

- Дата: 2026-05-12.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлено обновление шага 4 в окне `Git flow` после создания одного или нескольких MR/PR, в виджете `Коммиты проектов` автор теперь показывается сразу после short SHA, а полное сообщение коммита переносится на отдельную строку без UI-усечения, и у каждого dashboard-виджета появилась собственная кнопка обновления в header справа от счётчика.
- Ключевые моменты: `EditorApp` и `EditorPanelManager` выровняли `gitOverlayCreateReviewRequest` по tracked-request flow с `requestId`, текущими `promptBranch/projects` и scoped reread текущего overlay snapshot, поэтому step 4 перестал зависать после single/bulk create-review-request; `PromptDashboardService` открыл targeted refresh path для отдельных widget kinds, `PromptDashboard` добавил header refresh buttons и reuse shared `projects` refresh для `Ветки проектов` / `Коммиты проектов` / `MR/PR` / `Параллельные ветки`, а util `shouldClearPromptDashboardBusyActionFromWidget` теперь умеет снимать busy state после `refresh-widget:*`; focused host/component/util tests покрывают новый Git flow contract и dashboard UI/loader behavior.
- Файлы: src/types/messages.ts, src/webview/editor/EditorApp.tsx, src/providers/editorPanelManager.ts, src/services/promptDashboardService.ts, src/utils/promptDashboard.ts, src/webview/editor/components/PromptDashboard.tsx, tests/editorPanelManager.test.ts, tests/promptDashboardComponent.test.tsx, tests/promptDashboard.test.ts, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md, .vscode/prompt-manager/chat-memory/feature.instructions.md.

## 127: Задержка подтверждения запуска Copilot Chat

- Дата: 2026-05-12.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлено ложное зависание шага `Открываем Copilot Chat`, когда Prompt Manager слишком рано показывал ошибку неподтверждённого запуска, хотя VS Code отдавал новую chat session или request marker немного позже первой проверки; host-логика теперь даёт короткое grace-окно на позднее подтверждение и покрыта регрессионным тестом.
- Ключевые моменты: `EditorPanelManager` после первичного confirmation timeout повторно проверяет поздно появившуюся активную chat session через `StateService.getActiveChatSessionId()` и делает короткий дополнительный poll `waitForChatRequestCompletion()` перед тем, как показывать пользователю timeout; успешная поздняя привязка по active session или tracked request activity больше не шлёт ложную ошибку и продолжает обычный bind/open flow; regression test фиксирует именно этот late-confirmation path.
- Файлы: src/providers/editorPanelManager.ts, tests/editorPanelManager.test.ts, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md, .vscode/prompt-manager/chat-memory/feature.instructions.md.

## 126: Эллипсис путей в незакоммиченных файлах

- Дата: 2026-05-10.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлено сокращение путей в flat-строках блоков `Незакоммиченные файлы` и `Опережающие файлы` виджета `Ветки проектов`: теперь путь не укорачивается, пока помещается рядом с именем файла, а при нехватке места сегменты каталога сжимаются по реальной ширине строки и в первую очередь режутся самые длинные части пути.
- Ключевые моменты: `promptDashboard` util-слой теперь отдельно хранит normal path split и width-aware helper `fitPromptDashboardPathPartsToWidth()`, чтобы diff-title логика не зависела от UI compaction; `PromptDashboard.tsx` для flat incoming/dirty rows перешёл на runtime width measurement через `ResizeObserver` и canvas text measurement внутри row-local component, сохранив tree-view списки без изменений; focused util/component tests покрывают full-fit, longest-first shrink и SSR-safe rendering path.
- Файлы: src/utils/promptDashboard.ts, src/webview/editor/components/PromptDashboard.tsx, tests/promptDashboard.test.ts, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md, .vscode/prompt-manager/chat-memory/feature.instructions.md.

## 125: Добавить обязательные инструменты и автора

- Дата: 2026-05-09.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Start Chat теперь добавляет обязательную подсказку перед секцией `### Инструменты`, чтобы перечисленные Skills, MCP tools, hooks и preferred model воспринимались как обязательные инструменты задачи; дополнительно в видимом заголовке disclosure `Опережающие файлы` в виджете `Ветки проектов` теперь показываются авторы входящих upstream-коммитов, а открываемый diff сохраняет короткий понятный title с автором без длинного merge-base hash.
- Ключевые моменты: `chatMessageBuilder` использует новый локализованный ключ `chatMessage.toolsNote` и вставляет его перед списком инструментов; `GitService.getIncomingBranchAuthors()` собирает unique author list для диапазона `HEAD..@{upstream}`, `PromptDashboardService` прокидывает `incomingAuthors` в branch widget rows, `PromptDashboard.tsx` рисует заголовок `Опережающие файлы (author1, author2)`, а `EditorPanelManager` при открытии dashboard diff по-прежнему запрашивает latest file author через `GitService.getFileAuthorAtRef()` и собирает короткий title через `buildPromptDashboardFileDiffTitle()`; focused tests покрывают mandatory tools note, incoming authors и diff-title helper.
- Файлы: src/utils/chatMessageBuilder.ts, src/i18n/translations.ts, src/utils/promptDashboard.ts, src/services/gitService.ts, src/services/promptDashboardService.ts, src/providers/editorPanelManager.ts, src/webview/editor/components/PromptDashboard.tsx, src/types/promptDashboard.ts, tests/chatMessageBuilder.test.ts, tests/promptDashboard.test.ts, tests/gitService.test.ts, tests/promptDashboardService.test.ts, tests/promptDashboardComponent.test.tsx, README.md, CHANGELOG.md.

## 123: Clean excluded projects chat context

- Дата: 2026-05-08.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Start Chat now filters the `Excluded projects` chat section against the current workspace before sending the generated Markdown to Copilot, so stale excluded names that are no longer present as workspace folders do not leak into chat scope; a focused host-level regression test and user-facing docs were updated alongside the fix.
- Ключевые моменты: `EditorPanelManager` now resolves excluded project names through the same workspace scope helper used for visible prompt projects, but with `includeExcluded=true` and `fallbackToWorkspaceWhenSelectionInvalid=false`, which preserves only real excluded workspace folders without widening the list back to the full workspace; the regression test asserts the final start-chat query contains the surviving excluded project and omits a missing one.
- Файлы: src/providers/editorPanelManager.ts, tests/editorPanelManager.test.ts, README.md, CHANGELOG.md.

## 130: Dashboard pull action and incoming files

- Дата: 2026-05-07.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В виджете `Ветки проектов` per-project action теперь переключается с `Применить` на зелёную кнопку `Получить`, если выбранная текущая ветка отстаёт от upstream, а под проектом показывается зелёный disclosure-блок `Опережающие файлы` со списком входящих upstream-изменений.
- Ключевые моменты: `GitService` получил helper для `HEAD..@{upstream}` diff с rename/numstat-метаданными, `PromptDashboardService` прокидывает `incomingFiles` и выполняет dashboard-only pull одного проекта, `EditorPanelManager` и `EditorApp` добавили typed message flow `promptDashboardPullProject` с widget-first refresh и background AI review, `PromptDashboard` переиспользует existing branch patch viewer для incoming rows и очищает `pull-project:*` busy state только после готового `projects` widget; focused tests покрывают git/service/host/component/util слои.
- Файлы: src/services/gitService.ts, src/services/promptDashboardService.ts, src/types/messages.ts, src/utils/promptDashboard.ts, src/providers/editorPanelManager.ts, src/webview/editor/EditorApp.tsx, src/webview/editor/components/PromptDashboard.tsx, tests/gitService.test.ts, tests/promptDashboard.test.ts, tests/promptDashboardService.test.ts, tests/editorPanelManager.test.ts, tests/promptDashboardComponent.test.tsx, README.md, CHANGELOG.md.

## 129: Branch widget readability, excluded chat scope, and desktop publish targets

- Дата: 2026-05-06.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В dashboard-виджете `Ветки проектов` длинные project/file labels стали компактнее и понятнее, Start Chat теперь явно перечисляет `Исключенные проекты` как readonly-блок, а `.vscode/bash/publish.sh` публикует desktop VSIX для Linux, Windows и macOS вместо Linux-only потока; Web отдельно зафиксирован как пока не поддерживаемый runtime.
- Ключевые моменты: `promptDashboard` util-слой получил helper-ы для middle-ellipsis project names и сокращения intermediate path segments у dirty-file rows; `PromptDashboard.tsx` показывает path prefix отдельно от file name и обновляет branch widget после scoped file changes через `setTimeout(1000)` reactive path в `EditorPanelManager`; `chatMessageBuilder` и `EditorPanelManager` передают в Start Chat отдельный раздел `Excluded projects` с readonly note; `publish.sh` теперь итерирует desktop target matrix и prunes ONNX runtime payload под каждый target вместо удаления всех darwin/win32 assets заранее; README и CHANGELOG задокументированы, а host/component/unit tests покрывают новые dashboard и chat contracts.
- Файлы: src/utils/promptDashboard.ts, src/webview/editor/components/PromptDashboard.tsx, src/utils/chatMessageBuilder.ts, src/providers/editorPanelManager.ts, src/i18n/translations.ts, tests/promptDashboard.test.ts, tests/promptDashboardComponent.test.tsx, tests/chatMessageBuilder.test.ts, tests/editorPanelManager.test.ts, .vscode/bash/publish.sh, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 116: Скрывать закрытые промпты

- Дата: 2026-05-04.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Dashboard prompt editor обновлён так, чтобы `Активные промпты` скрывали closed-подсказки, `Ветки проектов` могли временно показывать все workspace-проекты через отдельный branch-only scope, dirty-file disclosure игнорировал path prefixes из `Prompt Manager › Git Overlay: Other Projects Excluded Paths`, нулевые `+0` / `-0` counters не рендерились, а `Параллельные ветки` скрывали уже гидратированные ветки без уникальных файлов.
- Ключевые моменты: `PromptDashboardProjectsData` получил отдельный `branchProjects` список только для branch widget, чтобы остальные dashboard cards оставались в prompt scope; `PromptDashboardService` собирает этот workspace-wide branch scope отдельным лёгким Git snapshot path с подробными dirty-file stats и одновременно отфильтровывает branch-widget uncommitted files по `otherProjectsExcludedPaths`; `PromptDashboard` по умолчанию оставляет branch widget prompt-scoped, переключает его на workspace rows только через локальный toggle `Показать все`, скрывает fully hydrated parallel rows без unique changes и больше не выводит нулевые `+0` / `-0` line-stat tokens; regression tests покрывают hidden closed activity rows, workspace-wide `branchProjects`, excluded-path filtering, show-all helper, zero-stat rendering и hidden empty parallel branches.
- Файлы: src/types/promptDashboard.ts, src/services/promptDashboardService.ts, src/webview/editor/components/PromptDashboard.tsx, tests/promptDashboardService.test.ts, tests/promptDashboardComponent.test.tsx, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 128: Keep hydrated parallel-branch rows stable when prompt branch is missing

- Дата: 2026-05-04.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлено раскрытие строк в виджете `Параллельные ветки`, чтобы placeholder branch row не исчезал во время lazy details hydration, если `Ветка Git` промпта отсутствует в конкретном репозитории; заодно в `PromptDashboard.tsx` над `styles` добавлено более заметное описание групп inline-стилей.
- Ключевые моменты: `PromptDashboardService` выбирает base branch для parallel hydration только из реально доступных branch names текущего project snapshot, предпочитая `prompt -> tracked -> current` только если такая ветка действительно существует в проекте; display и details paths теперь используют один и тот же helper, поэтому opened row не схлопывается из-за пустого hydrated result; regression test покрывает сценарий отсутствующей prompt branch в проекте и подтверждает, что detail refresh остается на `main`; `PromptDashboard.tsx` получил явный блок-комментарий перед `styles` и дополнительные subgroup comments рядом с branch controls и AI review styles.
- Файлы: src/services/promptDashboardService.ts, src/webview/editor/components/PromptDashboard.tsx, tests/promptDashboardService.test.ts, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 127: Fix dirty disclosure routing after dashboard loading

- Дата: 2026-05-04.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлен routing lazy hydration для `dirty:<project>` disclosure в prompt dashboard, чтобы правые line counters реально догружались через dedicated dirty path, даже если блок был открыт во время `projects` loading; заодно папки в shared file tree сделаны чуть тусклее по цвету.
- Ключевые моменты: `PromptDashboard` больше не отбрасывает dirty toggle key из-за пустого хвоста после `project` segment, переводит hydration expanded-blocks на effect после render и повторяет lazy hydrate для уже раскрытых commit/parallel/dirty секций после завершения widget refresh; regression test покрывает `resolveExpandedDetailsHydrationRequest('dirty:<project>')` и защищает dedicated route `dirty-files`.
- Файлы: src/webview/editor/components/PromptDashboard.tsx, tests/promptDashboardComponent.test.tsx, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 126: Speed up dirty-file counters and document dashboard file-row styles

- Дата: 2026-05-04.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Раскрытие блока `Незакоммиченные файлы` в prompt dashboard переведено на отдельный узкий dirty-only hydrate path, tracked line counters теперь собираются batched `git diff --numstat` по change groups, а в `PromptDashboard.tsx` добавлены описания style-групп и обновлена типографика/contrast status badges для file rows.
- Ключевые моменты: `PromptDashboard` передает в `hydratePromptDashboardProjectsDetails` причину `dirty-files`, чтобы `EditorPanelManager` и `PromptDashboardService` запускали новый mode `dirty-details`; этот mode использует `GitService.getGitOverlayProjectSnapshot` без branch/review/recent-commit hydration и merge-ит только свежие dirty-file данные обратно в cached project row; `GitService.getChangeGroups(includeDetails: true)` теперь батчит tracked numstat lookup на весь merge/staged/working-tree group вместо отдельных git diff вызовов на каждый файл; regression tests покрывают и dirty-only refresh path, и batched numstat enrichment.
- Файлы: src/types/messages.ts, src/webview/editor/EditorApp.tsx, src/webview/editor/components/PromptDashboard.tsx, src/providers/editorPanelManager.ts, src/services/promptDashboardService.ts, src/services/gitService.ts, tests/promptDashboardService.test.ts, tests/gitService.test.ts, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 125: Narrow dashboard file-detail hydration and reuse cached review state

- Дата: 2026-05-04.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Гидрация commit / parallel / dirty file lists в prompt dashboard стала project-scoped, а follow-up AI review теперь переиспользует уже загруженный MR/PR state вместо повторного review CLI прохода по тем же репозиториям.
- Ключевые моменты: `PromptDashboard` и `EditorApp` передают в `hydratePromptDashboardProjectsDetails` конкретный список раскрытых проектов; `PromptDashboardService` умеет частично обновлять только эти проекты и merge-ить result обратно в общий projects widget cache без full details refresh по всем workspace repos; `loadProjectsData('details')` больше не тащит review state, а `loadProjectsData('analysis')` подсовывает `prefetchedReviewStatesByProject` из свежего projects cache, чтобы follow-up AI review не повторял дорогие `gh`/`glab` запросы; regression tests покрывают и project-scoped details refresh, и reuse cached review state.
- Файлы: src/types/messages.ts, src/webview/editor/components/PromptDashboard.tsx, src/webview/editor/EditorApp.tsx, src/providers/editorPanelManager.ts, src/services/promptDashboardService.ts, tests/editorPanelManager.test.ts, tests/promptDashboardService.test.ts, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 124: Restore dirty-file counters with lazy hydration

- Дата: 2026-05-04.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Для disclosure-блока `Незакоммиченные файлы` возвращены правые line counters через existing lazy `details` hydration path, а spacing и контраст flat file rows дополнительно поджаты и усилены по screenshot feedback.
- Ключевые моменты: `PromptDashboardService` больше не просит `includeChangeDetails` на обычном `display` refresh и включает его только в `details` mode, поэтому первый paint остаётся лёгким; `PromptDashboard` теперь триггерит `hydratePromptDashboardProjectsDetails` и при раскрытии `dirty:` block, если у tracked/staged/working-tree файлов ещё нет `additions/deletions`; flat dirty-file rows используют цветной status badge вместо блеклого file glyph, вторичные подписи читаются контрастнее, а интервалы между файлами и папками в shared tree renderer ещё уменьшены.
- Файлы: src/services/promptDashboardService.ts, src/webview/editor/components/PromptDashboard.tsx, tests/promptDashboardService.test.ts, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 123: Improve dashboard file-row readability

- Дата: 2026-05-04.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Повышена читаемость списка незакоммиченных файлов и остальных file-tree rows в dashboard: шрифт и иконки увеличены, вертикальные интервалы стали компактнее, а шумные `—` для неизвестных dirty-file stats убраны из disclosure list.
- Ключевые моменты: `PromptDashboard` расширяет `DashboardFileTreeEntry` флагами для плоских file rows без branch prefix и для скрытия unknown line stats; dirty-files disclosure продолжает использовать shared clickable file-row renderer с `open diff`/highlight, но без лишних префиксов и без `work`-style noise; общие tree/file-row styles получили более крупную типографику и иконки при меньшем `minHeight`, чтобы на реальном screenshot UI читался лучше.
- Файлы: src/webview/editor/components/PromptDashboard.tsx, tests/promptDashboardComponent.test.tsx, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 122: Polish dashboard branch-widget warning cards

- Дата: 2026-05-04.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В `Ветки проектов` ошибки переключения веток и уведомление о незакоммиченных файлах оформлены как отдельные outline-блоки, а раскрытый список dirty files теперь использует тот же clickable file-row UI, что и остальные dashboard file trees.
- Ключевые моменты: `PromptDashboard` больше не показывает плоский список dirty files с непонятной меткой `work`; disclosure block теперь рендерит существующие dashboard file rows с `open diff`, `открыт`/`просмотрен` highlight и правыми `+ / ~ / -` line stats, заголовок `Незакоммиченные файлы` получил более яркий warning accent, а untracked/conflict file status badges в shared file-row tone mapping теперь читаются понятнее.
- Файлы: src/webview/editor/components/PromptDashboard.tsx, tests/promptDashboardComponent.test.tsx, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 121: Show branch-switch errors and dirty files inside dashboard branch widget

- Дата: 2026-05-03.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В виджете `Ветки проектов` теперь показываются ошибки переключения веток прямо под полем нужного проекта, а при наличии локальных незакоммиченных файлов отображается раскрываемое предупреждение со списком файлов.
- Ключевые моменты: `PromptDashboardService` хранит per-project ошибки переключения веток локально на уровне dashboard scope и накладывает их поверх projects widget без загрязнения shared projects cache; project summaries теперь содержат список `uncommittedFiles` из `merge/staged/working-tree/untracked` change groups; `PromptDashboard` показывает под селектором ветки branch-switch error и disclosure block `Незакоммиченные файлы`, а regression tests покрывают и mapping ошибок к project row, и рендер нового уведомления.
- Файлы: src/types/promptDashboard.ts, src/services/promptDashboardService.ts, src/webview/editor/components/PromptDashboard.tsx, tests/promptDashboard.test.ts, tests/promptDashboardService.test.ts, tests/promptDashboardComponent.test.tsx, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 120: Prefer current tracked branch in dashboard project widget

- Дата: 2026-05-03.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлено определение `tracked`-ветки в виджете `Ветки проектов`, когда в настройке `Prompt Manager › Codemap: Tracked Branches` указано несколько веток и текущая ветка проекта уже входит в этот список.
- Ключевые моменты: `PromptDashboardService` теперь берёт список tracked-веток из Codemap settings с тем же fallback, что и остальной Git/Codemap flow, а при отсутствии explicit tracked override предпочитает текущую ветку проекта, если она уже есть среди tracked-веток; добавлен regression test на сценарий `master` + `develop`, где проект уже стоит на `develop`, чтобы виджет не закреплял `master` как единственную tracked-ветку только из-за порядка в настройке.
- Файлы: src/services/promptDashboardService.ts, tests/promptDashboardService.test.ts, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 119: Align dashboard toolbar with prompt form header

- Дата: 2026-05-03.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Верхний toolbar правого dashboard prompt editor визуально выровнен по горизонтали с header-кнопками над формой промпта.
- Ключевые моменты: `PromptDashboard` теперь начинает rail с того же верхнего padding, что и header формы (`12px` вместо `16px`), поэтому иконка `pm`, заголовок `Обзор` и кнопка refresh больше не выглядят опущенными относительно кнопок в header слева; логика и размеры самих header action buttons не менялись.
- Файлы: src/webview/editor/components/PromptDashboard.tsx, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 118: Fix prompt dashboard progress fallback after agent sync

- Дата: 2026-05-03.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлено расхождение между progress bar в списке промптов и карточке `Статус промпта` в dashboard prompt editor для in-progress промптов, у которых `agent.json` уже содержит runtime progress, а `config.json` ещё не хранит поле `progress`.
- Ключевые моменты: `syncPromptDashboardStatusFromPrompt` теперь умеет переиспользовать самый свежий percent из уже загруженного status snapshot или explicit runtime override вместо fallback `50` для `in-progress`; `EditorApp` передаёт этот режим во все status-widget reconciliation paths (`promptAgentProgress`, полный snapshot, widget patch, локальные prompt edits); добавлен regression test на реальный сценарий `config.json` без progress и `agent.json` со значением `100`.
- Файлы: src/utils/promptDashboard.ts, src/webview/editor/EditorApp.tsx, tests/promptDashboard.test.ts, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 117: Runtime progress sync для status widget prompt dashboard

- Дата: 2026-05-03.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В prompt editor карточка `Статус промпта` теперь обновляется не только от локальных полей prompt и dashboard snapshot/widget сообщений, но и от runtime-поля `progress` в `agent.json`, когда агент меняет его вне обычного сохранения `config.json`.
- Ключевые моменты: `EditorPanelManager` подписывается на `**/agent.json`, дебаунсит внешние изменения и шлёт в webview отдельный message `promptAgentProgress`, не подменяя весь prompt payload; `EditorApp` применяет этот runtime progress только в status-widget reconciliation path, чтобы не записывать transient `agent.json` значение обратно в prompt config, а входящие dashboard snapshot/widget сообщения продолжают переиспользовать тот же override до следующего normal prompt open; добавлен host-level regression test на watcher sync и обновлены README/CHANGELOG.
- Файлы: src/providers/editorPanelManager.ts, src/types/messages.ts, src/webview/editor/EditorApp.tsx, tests/editorPanelManager.test.ts, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 116: Доработка dashboard prompt editor: статус, tracked-ветки и размер бренд-иконки

- Дата: 2026-05-03.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В правом dashboard prompt editor бренд-иконка над виджетами выровнена по размеру с header action button формы, `Tracked-ветка` в виджете `Ветки проектов` больше не создаёт отсутствующую локальную ветку автоматически, а карточка `Статус промпта` теперь синхронизируется сразу по локальным изменениям статуса и времени и не откатывается от более поздних snapshot/widget сообщений.
- Ключевые моменты: `PromptDashboardService` отделяет tracked-targets от prompt-branch/direct branch targets и отправляет их через no-create путь `GitService.switchBranchesByProject`; `GitService` для tracked dashboard switch сначала пытается local/remote checkout и при отсутствии ветки возвращает ошибку вместо `checkout -b`; `EditorApp` локально пересобирает `status` widget из текущего `prompt` и повторно применяет эту синхронизацию при входящих `promptDashboardSnapshot` и `promptDashboardWidgetSnapshot`, чтобы асинхронные обновления не перетирали более свежий статус; `PromptDashboard` теперь автоматически вычищает только те `branchDrafts`, которые после refresh уже совпали с новой текущей веткой или стали невалидными, поэтому поля в `Ветки проектов` возвращаются к фактической current branch после bulk/preset apply, а кнопка `Ветка промпта` деактивируется, если у промпта не задана `Ветка Git`; README и CHANGELOG обновлены под новую UX-логику dashboard.
- Файлы: src/services/gitService.ts, src/services/promptDashboardService.ts, src/utils/promptDashboard.ts, src/webview/editor/EditorApp.tsx, src/webview/editor/components/PromptDashboard.tsx, tests/gitService.test.ts, tests/promptDashboard.test.ts, tests/promptDashboardComponent.test.tsx, tests/promptDashboardService.test.ts, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md.

## 115: Обновить иконки расширения: панель, маркет, README

- Дата: 2026-05-03.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Обновлены брендовые иконки расширения: для Marketplace, README и About подготовлен новый color master asset с компактным lowercase pm wordmark и подчеркивающим accent-bar, а для Activity Bar и panel tabs подготовлен отдельный monochrome currentColor SVG в том же новом визуальном языке.
- Ключевые моменты: `media/icon.svg` и `media/icon-marketplace.svg` хранят редактируемый цветной мастер, `media/icon.png` пересобирается из цветного SVG при обновлении брендинга, `package.json`, README и showcase используют этот PNG, `media/sidebar-icon.svg` остаётся source of truth для Activity Bar container и webview panel tabs, а новая геометрия намеренно опирается на компактный lowercase pm wordmark и короткий underline-accent ради малых размеров.
- Файлы: media/icon.svg, media/icon-marketplace.svg, media/icon.png, media/sidebar-icon.svg, README.md, CHANGELOG.md, .github/instructions/changelog.instructions.md, .vscode/prompt-manager/chat-memory/feature.instructions.md.

## 114: Переработка виджетов: ветки, ИИ-обзор и файловое дерево

- Дата: 2026-05-03.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Переработаны dashboard-виджеты редактора промпта: `Ветки проектов` теперь выбирает текущую ветку первой и показывает роли current/prompt/tracked, dashboard обновляется и после локальных изменений параметров промпта на странице, и после внешних обновлений, и после git branch/repository-state changes в видимых prompt editor, status-card сразу отражает актуальные данные промпта, AI review получил понятные пользовательские разделы, а деревья файлов коммитов и параллельных веток стали спокойными explorer-like tree-list с компактными метриками `+ / ~ / -`; дополнительно старт dashboard при открытии панели облегчён, чтобы не подвешивать VS Code, git-reactive refresh после checkout стал branch-first и лёгким, а boot-time startup перестал запрашивать dashboard на placeholder prompt и дергать refresh на каждом Git repository open.
- Ключевые моменты: `GitService` обогащает `getCommitChangedFiles` и parallel branch summaries данными `git show/diff --numstat` с поддержкой rename brace paths, а expensive parallel branch scan теперь ограничен тем же render-limit вместо полного прохода по всем local cleanup branches; `PromptDashboard` строит компактный explorer-like tree-list без ASCII-connections, без boxed file rows и без action badges, но с агрегированными directory counters; `PromptDashboardService` больше не отдаёт stale status из тёплого scope-cache при same-scope изменениях промпта, умеет force-refresh только Git-backed `projects` widget, не запускает AI review на первом prompt-open critical path, не грузит pipeline status на обычном первом `projects` refresh и добирает его только для manual AI review/full refresh, не запрашивает per-file change detail enrichment в dashboard project snapshots, потому что виджеты используют только dirty/conflict membership, сериализует тяжёлые project enrichments и при git-reactive refresh сперва обновляет branch-backed state, переиспользуя закэшированные тяжёлые секции; `EditorPanelManager` переиспользует существующие git reactive watchers для dashboard refresh в видимых prompt editor, но не запускает dashboard refresh на каждый workspace file event, пропускает первый visible-event projects refresh сразу после open/switch, отправляет checkout-triggered dashboard refresh через lightweight reactive path и игнорирует built-in Git `onDidOpenRepository` bootstrap как источник dashboard refresh; `EditorApp` ждёт реальный loaded prompt перед первым dashboard snapshot и не перезапрашивает весь snapshot на каждый title/content input; AI prompt должен возвращать простые разделы `Что происходит`, `На что обратить внимание`, `Что сделать дальше`.
- Файлы: src/types/git.ts, src/services/gitService.ts, src/services/aiService.ts, src/utils/promptDashboard.ts, src/webview/editor/EditorApp.tsx, src/webview/editor/components/PromptDashboard.tsx, tests/gitService.test.ts, tests/promptDashboardComponent.test.tsx, README.md, CHANGELOG.md, .vscode/prompt-manager/chat-memory/feature.instructions.md.

## 113: Фоновая очередь распознавания и интерфейс записи

- Дата: 2026-04-28.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Для записи промпта с микрофона добавлена фоновая FIFO-очередь распознавания, компактный in-text индикатор прогресса, автоочередь и автозапуск следующей записи при лимите 05:00, а также исправлена упаковка runtime-зависимостей `@huggingface/transformers` в VSIX.
- Ключевые моменты: Active recording теперь отделен от background recognition jobs; `PromptVoiceService` обрабатывает Whisper/AI-коррекцию в controlled parallel workers, но выпускает completed text строго по исходному порядку очереди; ручной OK должен побеждать limit auto-restart race уже на press-down intent до click event; после OK webview должен игнорировать stale `recording`/`paused` recorder states, которые пришли уже после перехода в `processing`; `[prompt-voice][trace]` логи из webview и host помогают разбирать OK/limit/overlay races; `PromptVoiceTranscriptionService` preloads configured Whisper model/language during recording; TextArea bottom overlay/inset используется для queue chips без перекрытия текста; после вставки распознанного текста поле скроллится вниз; AI post-correction placeholder replies вроде “Пожалуйста, предоставьте текст для исправления/корректуры.” должны fallback-иться к raw Whisper text; тихая речь усиливается агрессивнее с повторным DC recenter после soft clipping.
- Файлы: .vscodeignore, src/services/promptVoice/promptVoiceService.ts, src/services/promptVoice/promptVoiceTranscriptionService.ts, src/services/promptVoice/promptVoiceRecorder.ts, src/types/messages.ts, src/webview/editor/voice/usePromptVoiceController.ts, src/webview/editor/components/PromptVoiceOverlay.tsx, src/webview/editor/components/PromptVoiceQueueIndicator.tsx, src/webview/editor/components/TextArea.tsx, src/webview/editor/EditorApp.tsx, src/i18n/translations.ts, tests/promptVoiceQueue.test.tsx, README.md, CHANGELOG.md, .vscode/prompt-manager/chat-memory/feature.instructions.md.

## 112: Кнопка «Начать на текущих ветках»

- Дата: 2026-04-28.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: В start-chat preflight окна Git Flow добавлена отдельная кнопка «Начать на текущих ветках», которая теперь показывается всякий раз, когда обычная кнопка «Начать» видна, но заблокирована. Также обновлены локализации, README, CHANGELOG и регрессионные тесты.
- Ключевые моменты: Новый CTA показывается только в режиме запуска чата и следует фактическому disabled-состоянию основной кнопки «Начать»; обычная кнопка «Начать» по-прежнему активируется после прохождения стандартной проверки веток, а альтернативная кнопка использует уже существующий путь запуска с `skipBranchMismatchCheck`.
- Файлы: src/webview/editor/components/GitOverlay.tsx, src/i18n/translations.ts, tests/gitOverlay.test.ts, README.md, CHANGELOG.md, .vscode/prompt-manager/chat-memory/feature.instructions.md.

## 110: Кнопка «Перейти в чат» вне черновика

- Дата: 2026-04-27.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Обновлена логика ActionBar, чтобы кнопка «Перейти в чат» отображалась для всех сохранённых статусов промпта, кроме «Черновик» и «Закрыт», при этом во время запуска нового чата по-прежнему показывается спиннер «Start Chat».
- Ключевые моменты: Открытие чата допускается для любого сохранённого нечернового и незакрытого промпта даже без уже восстановленного chat-entry состояния; путь запуска нового чата для draft остаётся отдельным и не должен перекрываться кнопкой открытия во время launch-pending.
- Файлы: src/webview/editor/components/ActionBar.tsx, tests/actionBar.test.ts, README.md, CHANGELOG.md, .vscode/prompt-manager/chat-memory/feature.instructions.md.

## 111: Исправить мерцание блока в Git Flow

- Дата: 2026-04-28.
- Автор: 🅰️🅻🅴🅺.
- Ветка: master.
- Что сделано: Исправлено мерцание блока «Изменения в других проектах» в шаге 1 Git Flow, стабилизирован root-список tracked-веток в summary/light snapshot до branch hydration, чтобы при открытии не мигали ложные step-1 предупреждения, и убран шумный built-in git state watcher, который мог удерживать auto-refresh в цикле. Добавлены регрессионные тесты и обновлена документация.
- Ключевые моменты: `gitOverlaySnapshot` обновляет выбранные проекты раньше `gitOverlayOtherProjectsSnapshot`, поэтому webview должен временно сохранять предыдущее `otherProjects`, пока новый lazy-снимок не подтвердит актуальный список; до branch hydration root `snapshot.trackedBranches` должен сохранять стабильный initial список tracked-веток, чтобы branch patches не оставляли UI без допустимой текущей tracked-ветки; `repository.state.onDidChange` нельзя использовать как триггер Git Flow auto-refresh, потому что его шумные пульсы легко держат `refreshQueued` в самоподдерживающемся цикле.
- Файлы: src/utils/gitOverlay.ts, src/webview/editor/EditorApp.tsx, src/services/gitService.ts, src/providers/editorPanelManager.ts, tests/gitOverlay.test.ts, tests/gitService.test.ts, tests/editorPanelManager.test.ts, README.md, CHANGELOG.md, .vscode/prompt-manager/chat-memory/feature.instructions.md.
