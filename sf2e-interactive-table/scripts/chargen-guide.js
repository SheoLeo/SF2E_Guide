import { openCharGenPicker } from "./chargen-picker.js";
const MODULE_ID = "sf2e-interactive-table";
const GUIDE_APP_ID = "sf2e-chargen-guide-app";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * Проверяет реальное состояние листа персонажа (PF2e / SF2e)
 * и возвращает массив проверок для каждого этапа (ключи 1..10).
 */
function evaluateSheet(actor) {
  if (!actor) return {};

  const items = actor.items ?? [];

  // Происхождение, наследие, черта происхождения
  const ancestry = actor.ancestry ?? items.find((i) => i.type === "ancestry");
  const heritage = actor.heritage ?? items.find((i) => i.type === "heritage");
  const ancestryFeat = items.find(
    (i) => i.type === "feat" && (i.category === "ancestry" || i.system?.category === "ancestry")
  );

  // Предыстория и класс
  const background = actor.background ?? items.find((i) => i.type === "background");
  const cls = actor.class ?? items.find((i) => i.type === "class");

  // Характеристики и 4 свободных повышения на 1 уровне
  const buildAttrs = actor.system?.build?.attributes ?? {};
  const isManualAttrs = Boolean(buildAttrs.manual);
  const lvl1Boosts = buildAttrs.boosts?.["1"] ?? buildAttrs.boosts?.[1] ?? [];
  const abilities = Object.values(actor.system?.abilities ?? {});
  const maxMod = abilities.reduce((max, a) => Math.max(max, a?.mod ?? 0), 0);
  const positiveModsCount = abilities.filter((a) => (a?.mod ?? 0) > 0).length;

  const hasFourBoosts = isManualAttrs ? positiveModsCount >= 4 : lvl1Boosts.length >= 4;
  const boostsLabel = isManualAttrs
    ? `Заполнены характеристики в ручном режиме (положительных: ${positiveModsCount})`
    : `Распределены 4 свободных повышения 1-го уровня (${lvl1Boosts.length}/4)`;

  // Навыки и заклинания
  const skills = Object.values(actor.system?.skills ?? {});
  const trainedSkillsCount = skills.filter((s) => (s?.rank ?? 0) >= 1).length;
  const hasSpellcasting = items.some((i) => i.type === "spellcastingEntry");
  const spellsCount = items.filter((i) => i.type === "spell").length;

  const step7Checks = [
    {
      label: `Выбраны обученные навыки (минимум 3, сейчас: ${trainedSkillsCount})`,
      passed: trainedSkillsCount >= 3
    }
  ];
  if (hasSpellcasting) {
    step7Checks.push({
      label: `Добавлены стартовые заклинания / фокусы (сейчас: ${spellsCount})`,
      passed: spellsCount > 0
    });
  }

  // Снаряжение и экипированная броня
  const gearTypes = new Set(["weapon", "armor", "equipment", "consumable", "backpack", "shield"]);
  const gearCount = items.filter((i) => gearTypes.has(i.type)).length;
  const armors = items.filter((i) => i.type === "armor");
  const wornArmor =
    actor.wornArmor ??
    armors.find((a) => a.isEquipped || a.system?.equipped?.carryType === "worn");

  const step8Checks = [
    {
      label: `Добавлено оружие или снаряжение в инвентарь (предметов: ${gearCount})`,
      passed: gearCount > 0
    }
  ];
  if (armors.length > 0) {
    step8Checks.push({
      label: wornArmor
        ? `Броня надета (${wornArmor.name})`
        : "Броня лежит в рюкзаке, но не надета — нажми иконку экипировки",
      passed: Boolean(wornArmor)
    });
  }

  // Боевые показатели
  const hpMax = actor.system?.attributes?.hp?.max ?? 0;
  const acVal = actor.system?.attributes?.ac?.value ?? 0;
  const heroPoints = actor.system?.resources?.heroPoints?.value ?? 0;

  // Финальное оформление
  const defaultNames = new Set(["", "new actor", "новый актёр", "новый актер"]);
  const cleanName = (actor.name ?? "").trim();
  const hasCustomName = !defaultNames.has(cleanName.toLowerCase());
  const hasCustomImg = Boolean(actor.img) && !actor.img.includes("mystery-man");

  return {
    3: [
      {
        label: ancestry ? `Происхождение: ${ancestry.name}` : "Происхождение не выбрано",
        passed: Boolean(ancestry)
      },
      {
        label: heritage ? `Наследие: ${heritage.name}` : "Наследие (Heritage) не выбрано",
        passed: Boolean(heritage)
      },
      {
        label: ancestryFeat
          ? `Черта происхождения: ${ancestryFeat.name}`
          : "Черта происхождения 1-го уровня не выбрана",
        passed: Boolean(ancestryFeat)
      }
    ],
    4: [
      {
        label: background ? `Предыстория: ${background.name}` : "Предыстория не выбрана",
        passed: Boolean(background)
      }
    ],
    5: [
      {
        label: cls ? `Класс: ${cls.name}` : "Класс не выбран",
        passed: Boolean(cls)
      }
    ],
    6: [
      {
        label: boostsLabel,
        passed: hasFourBoosts
      },
      {
        label: `Ключевая характеристика развита (макс. модификатор: +${maxMod})`,
        passed: maxMod >= 3
      }
    ],
    7: step7Checks,
    8: step8Checks,
    9: [
      {
        label: `Рассчитаны максимальные ПЗ (HP: ${hpMax})`,
        passed: hpMax > 0
      },
      {
        label: `Рассчитан Класс Брони (КБ: ${acVal})`,
        passed: acVal > 10
      },
      {
        label: `Выставлено Очко Героизма (сейчас: ${heroPoints})`,
        passed: heroPoints >= 1
      }
    ],
    10: [
      {
        label: hasCustomName ? `Имя персонажа: ${cleanName}` : "Укажи уникальное имя персонажа",
        passed: hasCustomName
      },
      {
        label: hasCustomImg ? "Портрет персонажа установлен" : "Загрузи портрет персонажа вместо стандартного",
        passed: hasCustomImg
      }
    ]
  };
}

function buildSteps(isSF2e) {
  return [
    {
      number: 1,
      shortTitle: "Концепция",
      title: "1. Продумай концепцию персонажа",
      summary: "Определи, кто твой герой, какую роль он занимает в команде и почему он участвует в этом приключении.",
      rules: [
        "Придумай краткий образ: характер, мотивацию и 1–2 яркие черты.",
        "Обсуди с группой роли в отряде: передовая, урон, поддержка/лечение, навыки и разведка.",
        isSF2e
          ? "Подумай о связи с сеттингом: родная планета или станция, отношение к технологиям и магии."
          : "Подумай о происхождении героя, его взглядах и связях с другими персонажами отряда."
      ],
      foundryTip: "На этом этапе ничего заполнять не нужно. Если листа персонажа ещё нет — попроси Мастера создать для тебя актёра и выдать права владельца."
    },
    {
      number: 2,
      shortTitle: "Основа характеристик",
      title: "2. Начальные характеристики (система ABC)",
      summary: "В 2-й редакции все 6 характеристик (СИЛ, ЛОВ, ТЕЛ, ИНТ, МДР, ХАР) начинают с модификатора +0.",
      rules: [
        "Ты будешь получать повышения (+1 к модификатору) на следующих шагах по формуле ABC: Происхождение (Ancestry) → Предыстория (Background) → Класс (Class).",
        "В конце ты распределишь ещё 4 свободных повышения.",
        "На 1-м уровне максимальный модификатор любой характеристики — +4."
      ],
      foundryTip: "Открой свой лист персонажа и перейди в окно редактирования характеристик («ABC» в верхней части листа) — Foundry сам отслеживает все этапы."
    },
{
      number: 3,
      shortTitle: "Происхождение",
      title: "3. Выбери происхождение (Ancestry)",
      summary: isSF2e
        ? "Вид твоего персонажа (например: андроид, веск, кассата, лашунта, человек, ширрен и др.)."
        : "Народность твоего персонажа (например: человек, эльф, дварф, гном, гоблин и др.).",
      rules: [
        "Запиши базовые ПЗ (HP), размер, скорость и стартовые языки.",
        "Примени повышения характеристик от происхождения (стандартные или альтернативные: 2 любых свободных повышения без недостатка).",
        "Выбери Наследие (Heritage) и одну Черту происхождения 1-го уровня (Ancestry Feat)."
      ],
      foundryTip: "Перетащи выбранные Происхождение, Наследие и Черту происхождения из Компендиума (вкладка справа) прямо на лист персонажа.",
      pickerButtons: [
        { category: "ancestry", label: "Выбрать происхождение", icon: "fa-solid fa-dna" },
        { category: "heritage", label: "Выбрать наследие", icon: "fa-solid fa-code-branch" }
      ]
    },
    {
      number: 4,
      shortTitle: "Предыстория",
      title: "4. Выбери предысторию (Background)",
      summary: "Кем персонаж был до начала приключений — его профессия, воспитание или ключевое событие прошлого.",
      rules: [
        "Получи 2 повышения характеристик: одно из двух указанных в предыстории и одно свободное (нельзя вложить оба в одну характеристику).",
        "Получи уровень владения «Обучен» (Trained) в указанном навыке и одном навыке Знаний (Lore).",
        "Получи бесплатную Черту навыка (Skill Feat), указанную в описании предыстории."
      ],
      foundryTip: "Перетащи предысторию из Компендиума на лист персонажа — навык, Знание и черта навыка добавятся автоматически.",
      pickerButtons: [
        { category: "background", label: "Выбрать предысторию", icon: "fa-solid fa-book-open" }
      ]
    },
    {
      number: 5,
      shortTitle: "Класс",
      title: "5. Выбери класс (Class)",
      summary: isSF2e
        ? "Основная боевая и ролевая специализация (Солдат, Оперативник, Мистик, Соляриан, Посланник, Техномант и др.)."
        : "Основная боевая и ролевая специализация (Воин, Плут, Волшебник, Жрец, Следопыт и др.).",
      rules: [
        "Получи +1 к ключевой характеристике класса (Key Attribute).",
        "Запиши классовые ПЗ (прибавляются к ПЗ от происхождения и модификатору Телосложения).",
        "Проверь стартовые уровни владения: Восприятие, спасброски, оружие, броня и классовый КС (Class DC).",
        "Выбери подкласс/доктрину и черту класса 1-го уровня, если она положена твоему классу."
      ],
      foundryTip: "Перетащи класс из Компендиума на лист. Если класс требует выбрать подкласс или стиль, Foundry покажет всплывающее окно выбора.",
      pickerButtons: [
        { category: "class", label: "Выбрать класс", icon: "fa-solid fa-user-astronaut" }
      ]
    },
    {
      number: 6,
      shortTitle: "4 повышения",
      title: "6. Распредели 4 свободных повышения",
      summary: "Финальная настройка характеристик персонажа на 1-м уровне.",
      rules: [
        "Выбери 4 РАЗНЫЕ характеристики и увеличь каждую на +1.",
        "Настоятельно рекомендуется довести ключевую характеристику своего класса до +4 — от неё зависит точность твоих атак или сложность заклинаний.",
        "Не забывай про Ловкость (КБ и Реакция), Телосложение (ПЗ и Стойкость) и Мудрость (Инициатива/Восприятие и Воля)."
      ],
      foundryTip: "Открой окно редактирования характеристик на листе персонажа и расставь 4 галочки в колонке «Уровень 1» (Level 1)."
    },
    {
      number: 7,
      shortTitle: "Навыки и магия",
      title: "7. Выбери навыки и заклинания",
      summary: "Настрой умения, в которых твой персонаж обучен, и выбери стартовую магию (если класс заклинатель).",
      rules: [
        "Распредели оставшиеся обученные навыки (количество зависит от класса + твой модификатор Интеллекта).",
        "Если происхождение, предыстория и класс дают обучение одному и тому же навыку, вместо дубликата выбери любой другой навык на свой вкус.",
        "Заклинателям: выбери фокусы (Cantrips) и заклинания 1-го ранга согласно таблице класса."
      ],
      foundryTip: "Перейди во вкладку «Навыки» (Skills) и выстави уровень «Обучен» (T). Заклинания перетаскиваются из Компендиума во вкладку «Заклинания»."
    },
    {
      number: 8,
      shortTitle: "Снаряжение",
      title: "8. Купи стартовое снаряжение",
      summary: isSF2e
        ? "На 1-м уровне ты получаешь 150 кредитов на покупку оружия, брони и оборудования."
        : "На 1-м уровне ты получаешь 15 золотых монет (15 зм) на покупку оружия, брони и припасов.",
      rules: [
        "Купи броню, которой твой класс обучен владеть (проверь порог Ловкости и требование к Силе у брони).",
        isSF2e
          ? "Возьми основное оружие (дальнего или ближнего боя), запасные батареи/патроны и комм-юнит (comm unit)."
          : "Возьми основное оружие (и запасное дальнобойное), а также классовый набор приключенца.",
        "Следи за переносимой массой (Bulk): предел без штрафов равен 5 + модификатор Силы."
      ],
      foundryTip: "Во вкладке «Инвентарь» добавь 150 кредитов, перетащи предметы из Компендиума и обязательно нажми иконку щита/рубашки, чтобы «Надеть» броню."
    },
    {
      number: 9,
      shortTitle: "Проверка цифр",
      title: "9. Проверь расчёт модификаторов",
      summary: "Убедись, что все боевые параметры рассчитались корректно.",
      rules: [
        "Класс Брони (КБ) = 10 + бонус Ловкости (до лимита брони) + владение + бонус брони.",
        "ПЗ (HP) = ПЗ происхождения + ПЗ класса + модификатор Телосложения.",
        "Проверь модификаторы атак выбранным оружием и убедись, что у тебя выставлено 1 Очко Героизма (Hero Point)."
      ],
      foundryTip: "Foundry считает все формулы сам. Тебе достаточно зайти на первую вкладку листа и убедиться, что броня экипирована, а у оружия корректный бонус попадания."
    },
    {
      number: 10,
      shortTitle: "Финал",
      title: "10. Финальные штрихи",
      summary: "Заверши оформление персонажа и покажи лист Мастеру перед началом сессии.",
      rules: [
        "Укажи имя, местоимения, возраст и краткое описание внешности.",
        "Заполни Эдикты и Анафемы (Edicts & Anathema) — принципы, которым следует герой, и то, чего он избегает.",
        "Проверь список языков (общий + языки происхождения + дополнительные языки по модификатору Интеллекта)."
      ],
      foundryTip: "Загрузи портрет персонажа (клик по картинке в левом верхнем углу листа) и настрой токен через кнопку «Прототип токена» (Prototype Token) в шапке окна листа."
    }
  ];
}

export class CharGenGuideApp extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(options = {}) {
    super(options);
    this.currentStep = 1;
    this.selectedActorId = game.user.character?.id ?? null;
    this.manualCompleted = this.#loadProgress();
  }

  static DEFAULT_OPTIONS = {
    id: GUIDE_APP_ID,
    classes: ["sf2e-chargen-guide"],
    tag: "section",
    window: {
      title: "Поэтапное создание персонажа",
      icon: "fa-solid fa-user-plus",
      resizable: true
    },
    position: {
      width: 820,
      height: 580
    },
    actions: {
      selectStep: CharGenGuideApp.#onSelectStep,
      prevStep: CharGenGuideApp.#onPrevStep,
      nextStep: CharGenGuideApp.#onNextStep,
      toggleComplete: CharGenGuideApp.#onToggleComplete,
      openMySheet: CharGenGuideApp.#onOpenMySheet,
      openPicker: CharGenGuideApp.#onOpenPicker
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/chargen-guide.hbs`
    }
  };

  get #storageKey() {
    return `${MODULE_ID}.chargen.${game.world.id}.${game.user.id}`;
  }

  #loadProgress() {
    try {
      const raw = localStorage.getItem(this.#storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  }

  #saveProgress() {
    try {
      localStorage.setItem(this.#storageKey, JSON.stringify([...this.manualCompleted]));
    } catch {
      // Игнорируем ошибку при ограниченном доступе к localStorage
    }
  }

  /** Возвращает всех доступных пользователю персонажей типа character */
  #getAvailableActors() {
    return game.actors.filter((a) => a.type === "character" && a.isOwner);
  }

  /** Определяет активного персонажа для автопроверки */
  getSelectedActor() {
    const available = this.#getAvailableActors();
    if (available.length === 0) return null;

    const byId = this.selectedActorId ? available.find((a) => a.id === this.selectedActorId) : null;
    if (byId) return byId;

    const assigned = game.user.character && available.find((a) => a.id === game.user.character.id);
    const chosen = assigned ?? available[0];
    this.selectedActorId = chosen.id;
    return chosen;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const isSF2e = true;
    const steps = buildSteps(isSF2e);

    const availableActors = this.#getAvailableActors();
    const selectedActor = this.getSelectedActor();
    const checksByStep = evaluateSheet(selectedActor);

    const enrichedSteps = steps.map((step) => {
      const checks = checksByStep[step.number] ?? [];
      const hasAutoChecks = checks.length > 0;
      const isAutoCompleted = hasAutoChecks && checks.every((c) => c.passed);
      const isManualCompleted = this.manualCompleted.has(step.number);
      const isCompleted = isAutoCompleted || isManualCompleted;

      return {
        ...step,
        checks,
        hasAutoChecks,
        isAutoCompleted,
        isManualCompleted,
        isCompleted,
        isActive: step.number === this.currentStep
      };
    });

    const activeStep = enrichedSteps.find((s) => s.number === this.currentStep) ?? enrichedSteps[0];
    const completedCount = enrichedSteps.filter((s) => s.isCompleted).length;
    const progressPercent = Math.round((completedCount / steps.length) * 100);

    context.systemLabel = isSF2e ? "Starfinder 2e" : "Pathfinder 2e";
    context.totalSteps = steps.length;
    context.completedCount = completedCount;
    context.progressPercent = progressPercent;

    context.hasActor = Boolean(selectedActor);
    context.showActorPicker = availableActors.length > 1;
    context.selectedActorName = selectedActor?.name ?? null;
    context.actorOptions = availableActors.map((a) => ({
      id: a.id,
      name: a.name,
      isSelected: a.id === selectedActor?.id
    }));

    context.steps = enrichedSteps;
    context.activeStep = activeStep;
    context.canPrev = activeStep.number > 1;
    context.canNext = activeStep.number < steps.length;

    return context;
  }

  /** Вешаем обработчик смены персонажа в выпадающем списке */
  _onRender(context, options) {
    super._onRender(context, options);
    const picker = this.element?.querySelector(".cg-actor-select");
    if (picker) {
      picker.addEventListener("change", (event) => {
        this.selectedActorId = event.currentTarget.value;
        this.render();
      });
    }
  }

  static #onSelectStep(event, target) {
    const stepNum = Number(target.dataset.step);
    if (!Number.isNaN(stepNum)) {
      this.currentStep = stepNum;
      this.render();
    }
  }

  static #onPrevStep() {
    if (this.currentStep > 1) {
      this.currentStep -= 1;
      this.render();
    }
  }

  static #onNextStep() {
    if (this.currentStep < 10) {
      this.currentStep += 1;
      this.render();
    }
  }

  static #onToggleComplete() {
    if (this.manualCompleted.has(this.currentStep)) {
      this.manualCompleted.delete(this.currentStep);
    } else {
      this.manualCompleted.add(this.currentStep);
    }
    this.#saveProgress();
    this.render();
  }

  static #onOpenMySheet() {
    const actor = this.getSelectedActor();
    if (actor) {
      actor.sheet.render(true);
    } else {
      ui.notifications.info(
        "У тебя пока нет доступного персонажа. Попроси Мастера создать актёра и назначить тебя владельцем."
      );
    }
  }

  static #onOpenPicker(event, target) {
    const category = target.dataset.category;
    const actor = this.getSelectedActor();
    openCharGenPicker({
      category,
      actorId: actor?.id ?? null
    });
  }
}

export function openCharGenGuide() {
  const existing = foundry.applications.instances.get(GUIDE_APP_ID);
  if (existing) {
    existing.render({ force: true });
    existing.bringToFront();
  } else {
    new CharGenGuideApp().render({ force: true });
  }
}

/** Обновляет открытый гайд в реальном времени, если изменился отслеживаемый актёр */
export function refreshCharGenGuide(actor = null) {
  const app = foundry.applications.instances.get(GUIDE_APP_ID);
  if (!app) return;

  if (!actor || app.selectedActorId === actor.id) {
    app.render();
  }
}