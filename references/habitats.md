# What to ask, by habitat

Prompts for the interview, not values to copy. Limits depend on species, size and age: propose them with a source and
have the keeper confirm.

## Any habitat

- What lives there, and what has gone wrong before?
- What is already installed and works? It may be better left alone: a good thermostat should stay in charge.
- How long can it survive without the device? That decides how loud a fault has to be.
- Who looks after it during holidays? That person needs the UI too.
- Home Assistant, Telegram or nothing? A dead controller cannot send alarms: something else must watch `…/status`.

## Reef and marine

- Channels and their wavelengths, and the lamp's cooling. Which corals, and how much light they get today: a stronger lamp or a new spectrum needs an acclimation cycle.
- Changes are dangerous when fast. Prefer long ramps, and never raise intensity in one step.
- Salt creep corrodes connectors and sensors. Ask where the electronics sit.
- Overheating kills in summer: ask about cooling as well as heating.
- Top-off adds fresh water: a stuck pump lowers salinity and floods. Level sensor, `max_on_s`, a leak sensor and a small reservoir.
- Dosing: volume per second must be measured by the keeper. Never leave two reagents free to run at the same moment.
- Return pump: a feeding pause is a manual hold with expiry, never without.
- Moonlight belongs well below 1 %: check that the driver can do it.

## Freshwater and planted

- Is there CO₂? It should stop before the lights go off, and never run at night. Which fish or shrimp?
- Algae: day length matters more than colour. Six to eight hours is a common start for a new planted tank.
- Unheated species (goldfish, many shrimp) need a high limit, not a heater.
- Water changes expose heater and probe to air: ask how the keeper will pause heating. A manual hold with expiry fits.

## Reptiles and amphibians

- Species, age, and whether it is active by day or by night.
- Two temperatures matter, basking spot and cool side. Where does each probe sit, and can the animal move or cover it?
- Does it need a cooler night? Then use `night`. Light-emitting heaters stay off at night: `night` without thresholds.
- UVB: which lamp, at what distance, for how many hours, and since when. Never include it in effects or dimming.
- Lightning and storms may stress the animal: leave effects out unless asked for.
- Humidity: a peak and a dry-out are often better than a constant value. Scheduled pulses do that; a threshold does not. Stagnant wet air causes respiratory disease: ask about ventilation.
- Brumation or seasons: use `year` for light. Seasonal temperature is not in the contract yet: the keeper changes the thresholds.
- Venomous or escape-prone species: nothing the device does may open the enclosure.

## Greenhouse and plants

- Sunlight already present? Then the lamp only supplements it: ask for hours and season.
- Frost limit, and what the heater can really sustain.
- Watering: pot or bed, drainage, water supply pressure. A mains-fed valve needs `max_on_s` and a leak sensor.
- Vents and fans against heating: thresholds must not overlap, or the two will fight.

## No lamp, no fan, or readings only

Perfectly valid devices. Do not suggest additions beyond safety. The UI then opens on the readings, with no empty light screen.
