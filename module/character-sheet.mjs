import { ManeuverModel, StyleModel, TechniqueModel, TraitModel } from "./data-models.mjs";
import { RollDialog } from "./roll-dialog.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

const TEMPLATES = "systems/fists-of-the-four-isles/templates/character-sheet";

/**
 * What an add button adds, keyed by its `data-kind`: the model that supplies the initial data of the new collection entry, and the data that sets the entry apart from the model's defaults.
 */
const ENTRY_KINDS = {
  trait: { model: TraitModel },
  style: { model: StyleModel },
  drive: { model: TraitModel, data: { desire: true } },
  trouble: { model: TraitModel, data: { trouble: "negative" } },
  technique: { model: TechniqueModel },
  maneuver: { model: ManeuverModel }
};

/**
 * The traits that share one row in play mode, as the keys of their names in FISTS.StartingTraits.
 */
const ROW_TRAITS = ["Physique", "Speed", "Will"];

/**
 * Describe one entry of a collection for the templates.
 * @param {string} collection  The path of the collection within the Actor, such as "system.traits"
 * @param {string} id  The key of the entry within the collection
 * @param {object} source  The source data of the entry
 * @param {Record<string, foundry.data.fields.DataField>} fields  The fields of the entry's model
 * @returns {object}
 */
function prepareEntry(collection, id, source, fields) {
  const path = `${collection}.${id}`;
  const names = Object.fromEntries(Object.keys(fields).map(key => [key, `${path}.${key}`]));
  return { collection, id, path, source, fields, names };
}

/**
 * Describe a collection of techniques or maneuvers for the entry-list template.
 * @param {string} title  The localization key of the list's heading
 * @param {string} kind  The key in ENTRY_KINDS of what the list's add button adds
 * @param {string} collection  The path of the collection within the Actor
 * @param {Record<string, object>} entries  The source data of the collection
 * @param {Record<string, foundry.data.fields.DataField>} fields  The fields of the entries' model
 * @returns {object}
 */
function prepareList(title, kind, collection, entries, fields) {
  return { title, kind, collection, entries: Object.entries(entries).map(([id, source]) => prepareEntry(collection, id, source, fields)) };
}

/**
 * Order two traits of one section: troubles after the other traits, which puts the drives above the troubles, and alphabetically by name within each. A trait with a blank name comes first of all, which puts a newly added trait beside the buttons that add one.
 * @param {{source: {name: string, trouble: string}}} a
 * @param {{source: {name: string, trouble: string}}} b
 * @returns {number}
 */
function compareTraits(a, b) {
  return (!b.source.name - !a.source.name) || (!b.source.trouble - !a.source.trouble) || a.source.name.localeCompare(b.source.name, game.i18n.lang);
}

/**
 * The sheet for the `character` Actor type.
 */
export class CharacterSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  /** @inheritDoc */
  static DEFAULT_OPTIONS = {
    classes: ["fists-of-the-four-isles", "character-sheet"],
    position: { width: 640, height: 720 },
    window: { contentClasses: ["standard-form"], resizable: true },
    form: { submitOnChange: true },
    actions: {
      addEntry: this.#onAddEntry,
      changeMode: this.#onChangeMode,
      deleteEntry: this.#onDeleteEntry,
      rollTrait: this.#onRollTrait
    }
  };

  /** @override */
  static PARTS = {
    playHeader: { template: `${TEMPLATES}/play/header.hbs`, templates: [`${TEMPLATES}/character-points.hbs`, `${TEMPLATES}/trouble-mark.hbs`] },
    playBody: { template: `${TEMPLATES}/play/body.hbs`, templates: [`${TEMPLATES}/play/trait-heading.hbs`, `${TEMPLATES}/play/entry-list.hbs`, `${TEMPLATES}/trouble-mark.hbs`], scrollable: [""] },
    editHeader: { template: `${TEMPLATES}/edit/header.hbs`, templates: [`${TEMPLATES}/character-points.hbs`, `${TEMPLATES}/trouble-mark.hbs`] },
    editBody: { template: `${TEMPLATES}/edit/body.hbs`, templates: [`${TEMPLATES}/edit/entry-list.hbs`], scrollable: [""] }
  };

  /**
   * The parts each mode renders. Play mode presents the character for use during a game; edit mode is the form that builds the character.
   */
  static MODE_PARTS = {
    play: ["playHeader", "playBody"],
    edit: ["editHeader", "editBody"]
  };

  /**
   * The mode the sheet is in, a key of MODE_PARTS.
   * @type {"play"|"edit"}
   */
  #mode = "play";

  /**
   * The form name of the field to focus when the sheet next renders.
   * @type {string|null}
   */
  #focusOnRender = null;

  /* -------------------------------------------- */

  /** @inheritDoc */
  _configureRenderOptions(options) {
    if ( !this.isEditable ) this.#mode = "play";
    else if ( options.renderContext === "createActor" ) this.#mode = "edit";
    super._configureRenderOptions(options);
  }

  /* -------------------------------------------- */

  /** @inheritDoc */
  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    const modeParts = this.constructor.MODE_PARTS[this.#mode];
    for ( const partId of Object.keys(parts) ) {
      if ( !modeParts.includes(partId) ) delete parts[partId];
    }
    return parts;
  }

  /* -------------------------------------------- */

  /** @inheritDoc */
  _getFrameButtons(options) {
    const buttons = super._getFrameButtons(options);
    if ( this.isEditable ) buttons.unshift({ icon: "fa-solid fa-pen-to-square", label: "FISTS.Sheets.Edit", action: "changeMode" });
    return buttons;
  }

  /* -------------------------------------------- */

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const system = context.source.system;
    const systemFields = this.actor.system.schema.fields;
    const traitTypes = systemFields.traits.element.types;

    context.systemFields = systemFields;
    context.characterPoints = this.actor.system.characterPoints;
    const traits = Object.entries(system.traits).map(([id, source]) => {
      const fields = traitTypes[source.type].fields;
      const trait = prepareEntry("system.traits", id, source, fields);
      trait.isStyle = source.type === "style";
      trait.lists = [prepareList("FISTS.Techniques.Title", "technique", `${trait.path}.techniques`, source.techniques, fields.techniques.element.fields)];
      if ( trait.isStyle ) trait.lists.push(prepareList("FISTS.Maneuvers.Title", "maneuver", `${trait.path}.maneuvers`, source.maneuvers, fields.maneuvers.element.fields));
      return trait;
    }).sort(compareTraits);
    context.traitSections = this.#prepareTraitSections(traits);
    context.techniques = prepareList("FISTS.Techniques.Title", "technique", "system.techniques", system.techniques, systemFields.techniques.element.fields);
    context.notesHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(system.notes, { secrets: this.actor.isOwner, relativeTo: this.actor });
    return context;
  }

  /* -------------------------------------------- */

  /**
   * Divide the traits between the sections of the sheet. The drives and the troubles have the first section, and every other trait the second.
   * In play mode, the traits named by ROW_TRAITS that have nothing to show but a name and a rating leave the list of the second section for its row, and that list runs from the highest rating to the lowest.
   * @param {object[]} traits  The traits as prepared for the templates, in the order compareTraits gives them
   * @returns {{title: string, add: {kind: string, label: string}[], row: object[], traits: object[]}[]}
   */
  #prepareTraitSections(traits) {
    const drivesAndTroubles = { title: "FISTS.DrivesAndTroubles.Title", add: [{ kind: "drive", label: "FISTS.Traits.AddDrive" }, { kind: "trouble", label: "FISTS.Traits.AddTrouble" }], row: [], traits: [] };
    const others = { title: "FISTS.Traits.Title", add: [{ kind: "trait", label: "FISTS.Traits.AddTrait" }, { kind: "style", label: "FISTS.Traits.AddStyle" }], row: [], traits: [] };
    const rowNames = new Set(ROW_TRAITS.map(key => game.i18n.localize(`FISTS.StartingTraits.${key}`)));
    for ( const trait of traits ) {
      const source = trait.source;
      const hasDetails = source.description || trait.lists.some(list => list.entries.length);
      if ( source.desire || source.trouble ) drivesAndTroubles.traits.push(trait);
      else if ( (this.#mode === "play") && rowNames.has(source.name) && !hasDetails ) others.row.push(trait);
      else others.traits.push(trait);
    }
    // The sort is stable, so traits of one rating keep their alphabetical order. Edit mode keeps the alphabetical order throughout, so that changing a rating leaves the trait where it is.
    if ( this.#mode === "play" ) others.traits.sort((a, b) => b.source.rating - a.source.rating);
    return [drivesAndTroubles, others];
  }

  /* -------------------------------------------- */

  /** @inheritDoc */
  _replaceHTML(result, content, options) {
    const modeParts = this.constructor.MODE_PARTS[this.#mode];
    for ( const element of content.querySelectorAll(":scope > [data-application-part]") ) {
      if ( !modeParts.includes(element.dataset.applicationPart) ) element.remove();
    }
    super._replaceHTML(result, content, options);
  }

  /* -------------------------------------------- */

  /** @inheritDoc */
  _syncPartState(partId, newElement, priorElement, state) {
    super._syncPartState(partId, newElement, priorElement, state);
    // Renaming a trait moves it to its alphabetical place, and marking it as a drive or a trouble moves it to another section, while the part keeps the scroll position it had. Scroll the focused field back into view.
    newElement.querySelector(":focus")?.scrollIntoView({ block: "nearest" });
  }

  /* -------------------------------------------- */

  /** @inheritDoc */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if ( this.#focusOnRender ) {
      this.element.querySelector(`[name="${this.#focusOnRender}"]`)?.focus();
      this.#focusOnRender = null;
    }
    const toggle = this.element.querySelector('.window-header [data-action="changeMode"]');
    if ( !toggle ) return;
    const editing = this.#mode === "edit";
    toggle.classList.toggle("fa-pen-to-square", !editing);
    toggle.classList.toggle("fa-check", editing);
    toggle.ariaLabel = game.i18n.localize(editing ? "FISTS.Sheets.Play" : "FISTS.Sheets.Edit");
  }

  /* -------------------------------------------- */

  /**
   * Switch between play mode and edit mode.
   * @this {CharacterSheet}
   */
  static async #onChangeMode() {
    this.#mode = this.#mode === "edit" ? "play" : "edit";
    await this.render();
  }

  /* -------------------------------------------- */

  /**
   * Add an entry to the collection named by the clicked button, and focus the new entry's name field.
   * @this {CharacterSheet}
   * @param {PointerEvent} event  The originating click event
   * @param {HTMLElement} target  The element which defines the [data-action]
   */
  static async #onAddEntry(event, target) {
    const { collection, kind } = target.dataset;
    const id = foundry.utils.randomID();
    const { model, data } = ENTRY_KINDS[kind];
    const entry = new model(data).toObject();
    this.#focusOnRender = `${collection}.${id}.name`;
    await this.actor.update({ [collection]: { [id]: entry } });
  }

  /* -------------------------------------------- */

  /**
   * Delete the collection entry named by the clicked button.
   * @this {CharacterSheet}
   * @param {PointerEvent} event  The originating click event
   * @param {HTMLElement} target  The element which defines the [data-action]
   */
  static async #onDeleteEntry(event, target) {
    const { collection, entryId } = target.dataset;
    await this.actor.update({ [collection]: { [entryId]: _del } });
  }

  /* -------------------------------------------- */

  /**
   * Open the roll dialog with the trait named by the clicked button as the basis.
   * @this {CharacterSheet}
   * @param {PointerEvent} event  The originating click event
   * @param {HTMLElement} target  The element which defines the [data-action]
   */
  static async #onRollTrait(event, target) {
    const trait = this.actor.system.traits[target.dataset.entryId];
    await this.renderChild(new RollDialog({ actor: this.actor, flavor: trait.name, basis: trait.rating }));
  }
}
