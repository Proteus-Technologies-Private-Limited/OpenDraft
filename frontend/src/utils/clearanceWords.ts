/**
 * The words the Clearance List goes by (utils/clearanceReport): names people
 * often have to check before a script is shot, and the words that tell a
 * business, a place or a person from an ordinary capital letter.
 *
 * A starting point, not a register of trademarks: a name that is not here is
 * still listed when the script writes it as a name, only without its kind.
 */
const list = (text: string) => text.split(',').map((word) => word.trim()).filter(Boolean);
const wordSet = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

/**
 * Products and brands. A `*` marks one that is also an everyday word or a
 * person's name, so it does not count alone at the start of a sentence or in
 * a line of capitals.
 */
export const BRANDS = list(`7-Up, Adidas, Advil, Adobe, Airbnb, Alexa*, Altoids, Amazon*, American Express, Android*, Apple*, Aspirin*, Audi, Barbie*, Batman,
  Ben & Jerry's, Bentley*, Big Mac, Birkenstock, BMW, Botox, Bud Light, Budweiser, Buick, Bugatti, Burberry, Cadillac, Calvin Klein, Camel*, Cartier*, Chanel*,
  Cheerios, Cheetos, Chevrolet, Chevy*, Chrysler*, Coca-Cola, Coca Cola, Coke*, Converse*, Coors, Corona*, Corvette, Diet Coke, Disney*, Dodge*, Doritos, Dove*,
  Dr. Pepper, Dr Pepper, Dyson*, Emmy*, Excel*, Facebook, Ferrari, Fender*, Fiat, Fitbit, Ford*, Gatorade, General Electric, Gibson*, Glock, Gmail, Google, GoPro, Grammy*,
  Gucci, Guinness, Harley, Harley-Davidson, Heineken, Heinz*, Hennessy, Hermès, Honda, Hyundai, Instagram, Jack Daniels, Jack Daniel's, Jaguar*, Jeep*, Jim Beam,
  Johnnie Walker, Kindle*, Kit Kat, Kool-Aid, Lamborghini, LEGO, Levi's, Lexus, Lincoln Town Car, LinkedIn, Lipton, Louis Vuitton, Lululemon, Lysol, Mac*, MacBook, Marlboro,
  Maserati, Mercedes*, Mercedes-Benz, Microsoft, Monopoly*, Motorola, Mountain Dew, Mustang*, Nerf, Netflix, Nike*, Nikon, Nintendo, Nissan, Nokia, Oldsmobile, Pontiac, Plymouth*, NyQuil, Oreo, Oreos, Oscar*,
  OxyContin, Pepsi, PlayStation, Porsche, Prada, Pringles, Prius, Prozac, Red Bull, Ray-Ban, Ray-Bans, Reddit, Rolex, Rolexes, Rolls-Royce, Rolls Royce, Samsung, Scrabble, Skittles, Smirnoff, Smith & Wesson,
  Snapchat, Snickers*, Solo cup, Sony, Spam*, Spider-Man, Spotify, Sprite*, Star Trek, Star Wars, Steinway, Stradivarius, Subaru, Superman, Swiss Army, Tesla*, TikTok, Tinder*, Toyota, Twinkie, Twinkies, Twitter,
  Tylenol, Valium, Vans*, Viagra, Vespa, Visa*, Volkswagen, Volvo, Vuitton, WhatsApp, Wikipedia, Windex, Winnebago, Xanax, Xbox, Yamaha, YouTube, Zippo, Zoom*`);

/** Trademarks people write as ordinary words, looked for in small letters too. */
export const EVERYDAY_TRADEMARKS = list(`band-aid, band-aids, chapstick, crock-pot, ebay, facetime, frisbee, imax, ipad, ipads, iphone, iphones, ipod, jacuzzi, jell-o, kleenex, onstar,
  photoshop, ping-pong, play-doh, popsicle, popsicles, post-it, post-its, q-tip, q-tips, rollerblades, sharpie, sharpies, skype, speedo, styrofoam, taser, tasers, tupperware, uber, velcro, xerox`);

/** Businesses and organizations, marked as the brands are. */
export const ORGANIZATIONS = list(`7-Eleven, ABC, ACLU, Associated Press, Alcoholics Anonymous, AT&T, Bank of America, BBC, Best Buy*, Boy Scouts, Burger King, CBS, Chase*, Chick-fil-A, CIA, Chipotle*, Citibank,
  CNN, Costco, Dairy Queen, DEA, Denny's, Domino's, Dunkin' Donuts, ESPN, FBI, FedEx, Four Seasons, Fox News, Gap*, Greyhound*, HBO, Hells Angels, Hilton*, Holiday Inn, Home Depot, Hooters*, IBM, IKEA, Interpol, KFC, KGB, KKK, Ku Klux Klan,
  Kmart, LAPD, Little League, Macy's, Marriott, McDonald's, McDonalds, MIT, MGM, MI5, MI6, MLB, MTV, NAACP, NASA, NBA, NBC, NCAA, NFL, NHL, NRA, NYPD, NYU, Olive Garden, Paramount*, PBS, Pizza Hut, Planned Parenthood, Playboy*,
  Red Cross, Red Lobster, Ritz*, Ritz-Carlton, Rolling Stone, Salvation Army, Scotland Yard, Sears, Newsweek, New York Times, Sotheby's, Starbucks, Subway*, Taco Bell, Target*, Tiffany's, UCLA, UNICEF, UPS, USC, Walgreens, Walmart, Wal-Mart, Wendy's, Whole Foods, YMCA`);

/** The last word of a business's or an institution's name: "Marlowe's Diner". */
export const BUSINESS_WORDS = wordSet(`academy agency airlines airport airways arena associates bakery bank bar breakfast barbershop bistro bookstore boutique brewery brothers burgers cab cabs
  café cafe cantina casino cathedral center centre chapel church cinema clinic club co coffee college company cornerstore corp corporation daily daughters dealership deli department dime diner electronics
  enterprises farms foundation funeral gallery garage gazette grill grocery group gym herald high hospital hotel inc industries inn institute insurance investments jewelers journal
  laundromat laundry library limited llc llp loan lounge ltd mall market media mortuary motel motors museum news nightclub partners pharmacy pizza pizzeria post prison pub records resort restaurant
  salon saloon savings school security seminary shop solutions sons spa stadium steakhouse store studio studios supermarket supply synagogue systems tavern technologies temple theater theatre times
  towing trust university winery zoo`);

/** The last word of a place's name: "Harlan County". */
export const PLACE_WORDS = wordSet(`alley apartments avenue ave bay beach blvd boulevard bridge building canyon cemetery city coast county court creek desert district drive estate falls field
  forest harbor harbour heights highway hills hill hwy island islands lake lane mountain mountains ocean park penitentiary pier plaza point port rd reservation ridge river road square station
  street terrace tower towers tunnel turnpike valley village woods`);

/** Before a name: this is a person. A character called by one is the same character. */
export const PERSON_TITLES = wordSet(`admiral agent aunt captain capt chief colonel congressman congresswoman coach corporal councilman councilwoman det detective doctor dr father gen general governor gov inspector judge
  justice king lady lieutenant lord lt madam madame major mayor miss mister mr mrs ms mx nurse officer pastor president prince princess principal prof professor queen rabbi reverend rev saint senator sergeant
  sgt sheriff sir sister trooper uncle`);

/** Written with a capital and no name to check: "Mom", "God", "Tuesday", "English". */
export const NOT_NAMES = wordSet(`i i'm i'll i'd i've ok okay tv dna id mom mommy mum mama momma dad daddy gramps grampa heavens papa pop pops grandma grandpa granny gran nana ma'am maam god lord jesus christ satan heaven hell bible christmas xmas easter thanksgiving
  halloween hanukkah ramadan monday tuesday wednesday thursday friday saturday sunday mondays tuesdays wednesdays thursdays fridays saturdays sundays january february march april may june july august
  september october november december am pm a.m p.m english french spanish german italian russian chinese japanese korean arabic latin greek american americans british irish scottish mexican
  canadian european african asian indian jewish catholic christian christians muslim muslims jews us u.s usa uk vo os oc pov cu ecu ext int cont'd contd later continuous day night morning evening act scene chapter episode
  part super title insert intercut montage flashback beat fade cut angle close wide end begin
  black white southern northern communist nazi
  yes no oh hey hi hello well please thanks sorry`);

/** Words a sentence starts with, whose capital is the sentence's. */
export const SENTENCE_STARTERS = wordSet(`a about above across after again against all almost alone along already also although always an and another any anybody anyone anything anyway are aren't around as
  ask at away back be because been before behind being below beneath beside besides between beyond big both bring but by call can can't come could couldn't damn dear did didn't do does doesn't don't
  don't down during each either else enough even ever every everybody everyone everything everywhere except excuse few finally find first for forget four from fuck fucking get give go goddamn going good got great guess had has hasn't have haven't he he'd he'll he's
  hear help her here here's hers herself him himself his hold how how's however if i'm in inside instead into is isn't it it'd it'll it's its itself just keep last later leave let let's like listen little look
  looks lots love make many maybe me meanwhile mine mine's meet more most move much must my myself near never new next nice nobody none nope nor not nothing now of off old on once one only onto or other our out outside over
  people perhaps pick put quick quiet quite rather really remember right run same say says see seen send several shall she she'd she'll she's shit should show shut since sit so some somebody someone something sometimes
  somewhere soon stand stay still stop such suddenly sure take talk tell than thank that that'll that's the their them then there there's these they they'd they'll they're they've think this those though three through
  throughout time to three four five six seven eight nine ten today together tomorrow tonight too toward towards tried try turn two under unless until up upon use very wait walk want was wasn't watch we we'd we'll we're we've welcome were weren't what what'd what's whatever when
  when's whenever where where's wherever whether which while who who'd who's whoever whose why will with within without won't would wouldn't yeah year years yet you you'd you'll you're you've your yours yourself`);

/** A part with no name of its own: every word of "YOUNG COP #2" is here or a number. */
export const GENERIC_PARTS = wordSet(`a an and another the of in on at with from first second third fourth old older young younger little big tall short fat thin new other male female some various several beautiful pretty handsome heavyset deep red-headed redheaded black white asian latino latina hispanic mexican chinese russian french german italian american english native teen teenage teenaged elderly drunk angry nervous masked bald blond blonde
  hooded uniformed plainclothes homeless rich lead senior junior head chief night day morning street bar hotel hospital school prison police security news tv radio store shop taxi cab bus truck flight train airline fire
  pizza party wedding desk front office government army military male
  accountant actor actress agent all ambassador anchor anchorman anchorwoman announcer assistant attendant audience aunt baby bailiff baker bandit banker barista barman barber bartender bartender's boss bouncer
  boy boys boyfriend bride brother businessman businesswoman bystander captain cashier chauffeur chef chief child children clerk coach commander commuter computer concierge cook cop cops coroner cousin crowd customer dad date daughter
  dealer delivery deputy detective director dispatcher doctor doorman driver emcee emt everyone ensemble chorus executive emcee farmer father fan female figure fireman firefighter fisherman foreman friend gangster gardener gentleman gentlemen giant girl girls girlfriend grandfather grandma
  grandmother grandpa groom guard guards guest guests guy guys henchman host hostess housekeeper husband inmate inspector intern interviewer janitor journalist judge juror kid kids kidnapper killer ladies lady landlady landlord lawyer librarian
  lieutenant lifeguard listener maid maid's mailman man manager man's mayor mechanic medic men messenger minister mob mom monk mother mover mugger narrator neighbor neighbour nephew niece nun nurse officer officers onlooker operator orderly owner paramedic passenger passerby pastor patient patron person
  pharmacist photographer pilot player policeman policewoman policemen porter president priest prisoner professor prosecutor protester psychiatrist rabbi receptionist recruit reporter robber sailor salesman saleswoman scientist secretary sergeant server sharecropper shepherd sheriff
  shooter shopkeeper singer sister soldier soldiers son speaker stranger student students surgeon suspect swat teacher technician teenager teller tenant thief thug thugs tourist townfolk townsfolk townspeople trooper uncle usher valet vendor veterinarian
  victim villager visitor voice voices waiter waitress warden wife witness woman women worker workers zombie zombies one two three four five six`);

/** A set with no name of its own: every word of "HOSPITAL HALLWAY" is here, a number or a character's. */
export const GENERIC_PLACES = wordSet(`a an and the of in on at by to near under behind front back side inside outside upper lower main master private small large old new abandoned empty other another same various nearby busy quiet dark city town rural suburban upscale seedy local first second
  third north south east west left right end top bottom moving parked traveling travelling underground
  later present past pre-dawn dawn dusk sunset sunrise day night morning afternoon evening moments continuous same time driving flying walking running moving establishing shot shots locations location montage flashback dream storm winter summer spring autumn fall
  about above across along approaching around beneath beside between beyond down further inside over through toward up creepy dirt dirty rough lone lonely deserted tiny big little huge tall wide narrow high low deep open closed sunny rainy snowy
  downstairs upstairs underwater backyard baseball basketball football soccer tennis court courts lecture fraternity sorority graduation graveside riverside roadside checkout quad path place places science fair pen tree trees edge ring rest stop
  airplane airport aisle alley alleyway ambulance apartment apartments area arena attic auditorium balcony ballroom bank bar barn barracks basement bathroom bathrooms bay beach bed bedroom bedrooms boardroom boat bridge building bunker bus bushes
  cab cabin café cafe cafeteria camp campsite car carriage casino castle cave cell cellar cemetery chapel church classroom cliff clearing clinic closet club coast cockpit coffee college compound computer conference control convenience corner corridor corridors cottage counter country courthouse courtroom courtyard cubicle
  deck den department desert desk diner dining dock docks dock door doorway dorm downtown dressing driveway driver's elevator emergency engine entrance entryway exam factory family farm farmhouse field fire floor forest foyer freeway funeral garage garden gas gate grave graveyard greenhouse
  grocery ground guest gym hall halls hallway hallways hangar highway hill hillside home homes hospital hotel house houses hut interrogation interview intersection island jail jungle kid's kitchen lab laboratory lake landing laundromat laundry lawn library living lobby locker lodge loft lounge lot luxury
  mall mansion market meadow medical meeting mess mine morgue motel mountain mountains museum neighborhood neighbourhood newsroom nightclub nursery ocean office offices operating orchard pantry parking park party passage patio penthouse pharmacy phone pier plane playground plaza police pool porch precinct prison pub
  ranch reception recovery residence resort restaurant restroom river road roadside roof rooftop room rooms ruins runway sauna school schoolyard sea seat section security sewer shack shed ship shipyard shop shore shower showers sidewalk space spaceship square squad stable stadium stage stairs staircase stairway stairwell station store
  storage street streets studio study submarine suburb subway suite supermarket surgery swamp swimming taxi tavern temple tent terminal terrace theater theatre throne toilet tower track tracks trail trailer train trench truck tunnel university van valley vault vehicle village waiting walkway ward warehouse washroom water waterfront window woods workshop yard`);

/** A sentence with one of these is about music that is heard. */
export const MUSIC_SENTENCE = /\b(?:songs?|music|musical|jukebox|soundtrack|ballad|hums?|humming|sings?|singing|sang|sung|albums?|lyrics|tunes?|melody|karaoke|vinyl|playlist|anthem|hymn|concerto|symphony|sonata|aria|mixtape)\b/i;
/** With a title in quotation marks, these say as much: `"Clair de Lune" plays`. */
export const TITLE_PLAYS = /\b(?:plays?|playing|radio|stereo|record|by)\b/i;
/** Something with words on it that the camera sees. */
export const SIGN_SENTENCE = /\b(?:signs?|reads?|reading|marquee|posters?|headlines?|labell?ed|labels?|billboard|banner|plaque|logo|caption|stenciled|embroidered|emblazoned|t-shirt|sticker|neon|book|magazine|newspaper|titled|entitled|called|named)\b/i;
