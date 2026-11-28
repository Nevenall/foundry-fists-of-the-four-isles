const { BooleanField, EmbeddedDataField, HTMLField, NumberField, StringField, TypedObjectField, TypedSchemaField } = foundry.data.fields;

// A collection is a TypedObjectField: an object that maps a generated id to an entry.

/**
 * The `type` field a TypedSchemaField reads to choose the model for an entry.
 * @param {string} type
 * @returns {StringField}
 */
function typeField(type) {
  return new StringField({ required: true, blank: false, initial: type, validate: value => value === type, validationError: `must be equal to "${type}"` });
}

/**
 * The price of a technique or maneuver in character points.
 * @returns {NumberField}
 */
function costField() {
  return new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 });
}

/* -------------------------------------------- */
/*  Embedded Models                             */
/* -------------------------------------------- */

export class TechniqueModel extends foundry.abstract.DataModel {
  static defineSchema() {
    return {
      name: new StringField({ required: true }),
      description: new StringField({ required: true }),
      cost: costField()
    };
  }
}

export class ManeuverModel extends foundry.abstract.DataModel {
  static defineSchema() {
    return {
      name: new StringField({ required: true }),
      description: new StringField({ required: true }),
      cost: costField()
    };
  }
}

export class TraitModel extends foundry.abstract.DataModel {
  static defineSchema() {
    return {
      type: typeField("trait"),
      name: new StringField({ required: true }),
      description: new StringField({ required: true }),
      rating: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      // Blank for a trait that is not a trouble. A trouble is either only negative or double-sided: one with a positive side as well.
      trouble: new StringField({ required: true, blank: true, choices: { negative: "FISTS.Trouble.Choices.negative", doubleSided: "FISTS.Trouble.Choices.doubleSided" } }),
      desire: new BooleanField(),
      magic: new BooleanField(),
      techniques: new TypedObjectField(new EmbeddedDataField(TechniqueModel))
    };
  }

  /** @inheritDoc */
  static migrateData(source, options) {
    // Stored data may hold `trouble` as a boolean, where true marks a trouble of unrecorded kind. It becomes an only negative trouble.
    if ( typeof source.trouble === "boolean" ) source.trouble = source.trouble ? "negative" : "";
    return super.migrateData(source, options);
  }
}

export class StyleModel extends TraitModel {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      type: typeField("style"),
      maneuvers: new TypedObjectField(new EmbeddedDataField(ManeuverModel))
    };
  }
}

/* -------------------------------------------- */
/*  Actor Models                                */
/* -------------------------------------------- */

/**
 * The traits a character starts with: the key of each trait's name in FISTS.StartingTraits, and the rest of the trait's data.
 */
const STARTING_TRAITS = {
  Physique: { rating: 1 },
  Speed: { rating: 1 },
  Fighting: { rating: 0 },
  Shooting: { rating: 0 },
  Banter: { rating: 0 },
  Will: { rating: 1 },
  Drive: { rating: 1, desire: true },
  Trouble: { rating: 3, trouble: "negative" }
};

/**
 * Build the trait collection of a character that is created without one.
 * @returns {Record<string, object>}
 */
function startingTraits() {
  return Object.fromEntries(Object.entries(STARTING_TRAITS).map(([key, data]) => [foundry.utils.randomID(), new TraitModel({ ...data, name: game.i18n.localize(`FISTS.StartingTraits.${key}`) }).toObject()]));
}

export class CharacterDataModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      notes: new HTMLField(),
      fatePoints: new NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
      traits: new TypedObjectField(new TypedSchemaField({ trait: TraitModel, style: StyleModel }), { initial: startingTraits }),
      techniques: new TypedObjectField(new EmbeddedDataField(TechniqueModel))
    };
  }

  /** @inheritDoc */
  static migrateData(source, options) {
    // Stored data may hold `fatePoints` as an object, whose `value` is the number of fate points.
    if ( foundry.utils.getType(source.fatePoints) === "Object" ) source.fatePoints = source.fatePoints.value;
    return super.migrateData(source, options);
  }

  /**
   * The character points the character has spent. No spending rule is enforced on them, because NPCs use the same data and are not built by the character creation rules.
   * @typedef {object} CharacterPoints
   * @property {number} traits  The ratings of the traits that are not troubles
   * @property {number} techniques  The costs of the techniques and maneuvers of the traits, plus twice the costs of the independent techniques
   * @property {{negative: number, doubleSided: number}} troubles  The ratings of the troubles, totalled for each kind of trouble
   * @property {number} total  traits + techniques − troubles.negative. An only negative trouble grants its rating in points; a double-sided trouble counts for nothing.
   */

  /** @inheritDoc */
  prepareDerivedData() {
    super.prepareDerivedData();
    const points = { traits: 0, techniques: 0, troubles: { negative: 0, doubleSided: 0 } };
    for ( const trait of Object.values(this.traits) ) {
      if ( trait.trouble ) points.troubles[trait.trouble] += trait.rating;
      else points.traits += trait.rating;
      for ( const entry of [...Object.values(trait.techniques), ...Object.values(trait.maneuvers ?? {})] ) points.techniques += entry.cost;
    }
    for ( const technique of Object.values(this.techniques) ) points.techniques += 2 * technique.cost;
    points.total = points.traits + points.techniques - points.troubles.negative;

    /** @type {CharacterPoints} */
    this.characterPoints = points;
  }
}
