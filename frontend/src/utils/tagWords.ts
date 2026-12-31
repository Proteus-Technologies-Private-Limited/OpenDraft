/**
 * The English words Suggested Tags looks for, by the built-in category each
 * belongs to (utils/tagSuggestions).
 *
 * Nouns are written in the singular and found in the plural too; verbs are
 * written plain and found as "-s", "-ing" and "-ed". A noun ending in `*` is as
 * often another word ("he watches", "she guns the engine"), so it counts only
 * after an article, a possessive or a number. The lists hold what a department
 * has to find, make or hire, not everything a room contains: a suggestion the
 * writer has to turn down costs more than one they have to tag by hand.
 */
const list = (text: string) => text.split(',').map((word) => word.trim()).filter(Boolean);

export const TAG_NOUNS: Record<string, string[]> = {
  extras: list(`crowd, passerby, passer-by, bystander, onlooker, pedestrian, commuter, spectator, audience, mob, protester,
    party guest, wedding guest, partygoer, diner patron, bar patron, concertgoer, mourner`),
  stunts: list(`fistfight, fist fight, brawl, sword fight, gunfight, gun fight, shootout, shoot-out, car chase, foot chase,
    car crash, somersault, backflip, headbutt, chokehold`),
  vehicles: list(`car, police car, squad car, patrol car, cop car, race car, sports car, getaway car, taxi, cab*, truck, pickup truck, pickup*,
    tow truck, fire truck, fire engine, food truck, van, minivan, SUV, sedan, limousine, limo, hearse, jeep, station wagon,
    convertible*, ambulance, bus, school bus, tour bus, motorcycle, motorbike, scooter, moped, bicycle, bike*, skateboard,
    train*, subway train, tram, boat, speedboat, rowboat, sailboat, fishing boat, yacht, ship*, ferry, canoe, kayak, raft, jet ski,
    submarine, airplane, aeroplane, plane, private jet, fighter jet, jet*, helicopter, chopper*, hot air balloon, tank*, tractor,
    bulldozer, forklift, snowmobile, golf cart, carriage, wagon, RV, camper van, spaceship, spacecraft, wheelchair van`),
  props: list(`gun, handgun, pistol, revolver, rifle, sniper rifle, shotgun, machine gun, holster, bullet, knife, switchblade, dagger,
    sword, machete, axe, crossbow, bow and arrow, spear, grenade, baseball bat, crowbar, hammer*, screwdriver, wrench, shovel*, rope,
    duct tape, handcuffs, handcuff, walkie-talkie, walkie talkie, phone, cell phone, cellphone, smartphone, telephone, payphone,
    laptop, tablet, laptop computer, flash drive, thumb drive, hard drive, camera*, video camera, microphone, binoculars, telescope, flashlight,
    torch*, lantern, candle, lighter*, matchbook, cigarette, cigar, ashtray, pipe*, wallet, purse, handbag, backpack, briefcase, suitcase,
    duffel bag, duffle bag, satchel, passport, driver's license, credit card, business card, ID card, badge, envelope, letter*, postcard, newspaper, magazine,
    notebook, diary, journal, book*, bible, photo, photograph, photo album, polaroid, map*, blueprint, clipboard, folder, file*, document, contract*,
    pen*, pencil, keys, key*, car keys, key card, keycard, padlock, umbrella, bouquet, teddy bear, doll, toy, balloon, gift*, present*, birthday cake,
    coffee cup, coffee mug, mug*, teacup, teapot, wine glass, wine bottle, beer bottle, champagne bottle, whiskey bottle, bottle*, flask,
    syringe, pill, pill bottle, stethoscope, scalpel, first aid kit, crutch, cane*, wheelchair, stretcher, body bag, urn, coffin, casket,
    guitar, violin, trumpet, saxophone, harmonica, basketball*, football*, soccer ball, baseball*, tennis racket, golf club, fishing rod,
    chessboard, deck of cards, playing card, poker chip, dice, shopping bag, grocery bag, lunchbox, tray*, frying pan, remote control,
    paper airplane, paper aeroplane, paper plane, paper boat, toy airplane, toy plane, toy helicopter, toy car, toy truck, toy train, toy boat,
    model airplane, model plane, model train, model boat, model ship, necklace, locket, bracelet, wedding ring, engagement ring, diamond ring, ring*, watch*, pocket watch, wristwatch, trophy, medal, compass, treasure chest,
    bomb*, detonator, stopwatch, megaphone, fire extinguisher, sleeping bag, toolbox, bucket, broom, mop*, ladder`),
  'special-effects': list(`explosion, fireball, flame, bonfire, campfire, smoke*, fog*, mist*, steam*, rain*, downpour, rainstorm, thunderstorm, snow*,
    snowfall, blizzard, hail*, lightning, spark*, gunshot, gunfire, muzzle flash, bullet hole, squib`),
  costumes: list(`tuxedo, business suit, suit*, three-piece suit, wedding dress, wedding gown, evening gown, gown, dress*, cocktail dress, skirt*, blouse, sundress,
    leather jacket, denim jacket, jacket, blazer, trench coat, overcoat, raincoat, fur coat, lab coat, coat*, cloak*, cape*, hoodie, sweatshirt, sweater,
    cardigan, T-shirt, tank top, jeans, overalls, uniform, police uniform, school uniform, military uniform, scrubs*, hospital gown, robe*, bathrobe, kimono, sari,
    pajamas, pyjamas, nightgown, lingerie, swimsuit, bikini, wetsuit, spacesuit, armor, armour, bulletproof vest, hard hat, helmet, baseball cap,
    cowboy hat, top hat, fedora, beanie, hat*, crown*, tiara, veil*, headscarf, scarf, glove, bow tie, necktie, sunglasses, eyeglasses, reading glasses, eyepatch,
    apron, high heels, stilettos, sneaker, cowboy boot, combat boot, boot*, ski mask, gas mask, mask*, balaclava`),
  makeup: list(`scar*, tattoo, black eye, bloody nose, bruise*, gash, stab wound, gunshot wound, bullet wound, wound*, wig, fake blood, blood, beard,
    fake mustache, mustache, moustache, prosthetic, face paint, zombie`),
  animals: list(`dog, guard dog, police dog, puppy, cat*, kitten, horse, pony, donkey, mule, cow*, bull*, pig, goat, sheep, lamb, chicken, rooster, goose, duck*,
    pigeon, parrot, crow*, raven, seagull, owl, hawk*, eagle, falcon, rat*, mouse*, rabbit, squirrel, raccoon, fox*, wolf, coyote, bear*, lion, tiger, elephant, monkey, camel, deer,
    snake*, rattlesnake, lizard, alligator, crocodile, goldfish, shark, dolphin, spider, tarantula, cockroach, bee, butterfly`),
  music: list(`jukebox, marching band, string quartet, church choir, choir, orchestra, live band, record player`),
  'set-dressing': list(`chandelier, fireplace, grandfather clock, piano, grand piano, Christmas tree, neon sign, bookcase, bookshelf, four-poster bed, hospital bed,
    pool table, vending machine, pinball machine, slot machine, aquarium, fish tank, statue, tapestry, throne, altar, billboard,
    gravestone, tombstone, headstone, whiteboard, blackboard, chalkboard, bulletin board, typewriter, stained glass window, disco ball`),
  greenery: list(`hedge*, potted plant, houseplant, rose bush, flower bed, sunflower, vine, cactus, cornfield, wildflower, fallen tree`),
  'special-equipment': list(`crane shot, steadicam, dolly shot, drone shot, aerial shot, underwater camera, underwater shot`),
  vfx: list(`hologram, force field, forcefield, laser beam, portal, flying saucer, UFO, dragon, alien creature, tentacle, energy beam, green screen`),
  'optical-fx': list(`split screen, freeze frame, title card, slow motion, time lapse, time-lapse`),
};

export const TAG_VERBS: Record<string, string[]> = {
  stunts: list(`punch, tackle, wrestle, headbutt, body-slam, strangle, dive through, dive off, leap from, leap off, jump from, jump off, crash through, crash into`),
  intimacy: list(`kiss, make love, have sex, make out with, undress`),
  'special-effects': list(`explode, burst into flames, erupt in flames, catch fire`),
  vfx: list(`teleport, vanish into thin air, morph into`),
};

/** Forms the regular endings do not give. */
export const IRREGULAR_FORMS: ReadonlyMap<string, string[]> = new Map(Object.entries({
  knife: ['knives'], wolf: ['wolves'], scarf: ['scarves'], mouse: ['mice'], goose: ['geese'], passerby: ['passersby'], 'passer-by': ['passers-by'],
  cactus: ['cacti'], sheep: [], deer: [], dive: ['dove'], leap: ['leapt'], have: ['has', 'having', 'had'], make: ['makes', 'making', 'made'],
  catch: ['catches', 'catching', 'caught'], burst: ['bursts', 'bursting'],
}));

/** Phrases that hold one of the words above and are something else. */
export const NOT_TAGS = list(`phone call, phone number, phone book, phone booth, phone line, car park, car door, car seat, car window, car horn, gun shop,
  book club, book shop, book store, train station, train track, train of thought, bus stop, bus station, bus driver, taxi driver, cab driver, truck driver, truck stop,
  boat house, dog house, dog park, horse around, cat walk, bull's eye, fire escape, pen pal, letter opener, key ring, key hole, bear hug, wolf whistle, rat race,
  crow's feet, dress shop, dress rehearsal, hat stand, coat rack, coat hanger, coat closet, blood pressure, blood type, blood test, map of the, book of the,
  crown of his head, crown of her head, candle light, bottle opener, camera angle, camera pans, camera pushes, camera pulls, camera moves, camera follows, camera holds,
  file cabinet, filing cabinet, hat rack, rain coat, chicken pox,
  jet black, jet lag, toy store, magazine stand, newspaper stand, plane ticket, train ticket, bus ticket, jacket pocket, coat pocket, bullet points, bullet point`);
