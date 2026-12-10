# Synthetic Amharic rows: hand-check sample

20 selected rows (seeded sample of 1487) and 10 dropped candidates. Source: en-US MASSIVE train rows, translated into Amharic by TranslatePsy-AfriSLM-0.8B Q8_0. The experimenter does not read Amharic: every Amharic text, and every gold argument on its own, is translated back to English by the same model (scripts/backtranslate-night.mjs), and the back-translation is compared with the original English. A back-translation error can hide a good row or make a bad one look fine; the verdicts are in DATA-NOTES.md.

| # | MASSIVE id | Tool | English (MASSIVE) | Amharic (machine) | Back to English (machine) | Gold arguments (back to English) |
|---|---|---|---|---|---|---|
| 1 | 3619 | get_weather | what's the weather like in [place_name : sydney] | በሲድኒ የአየር ሁኔታ ምን ይመስላል | What is the weather like in Sydney | place: በሲድኒ (back: In Sydney) |
| 2 | 327 | get_weather | [date : sunday] | እሁድ | Sunday | date: እሁድ (back: Sunday) |
| 3 | 15016 | get_route | what is the quickest route by boat to [place_name : japan] | ወደ ጃፓን በጀልባ ለመድረስ በጣም ፈጣኑ መንገድ ምንድነው | What is the fastest way to get to Japan by boat? | destination: ጃፓን (back: Japan) |
| 4 | 2990 | get_news | new news [news_topic : tech] | አዲስ ዜና ቴክ | New news from Tech | topic: ቴክ (back: Tech) |
| 5 | 8893 | create_event | add new event to calendar and name as [event_name : anna] | አዲስ ክስተት ወደ የቀን መቁጠሪያው በመጨመር ስሙን አና ብሎ ይግለጹ | Add a new event to the calendar and name it Anna | title: አና (back: Anna) |
| 6 | 3897 | get_weather | what will the weather be like in [place_name : austin] on [date : march sixteenth] | በመጋቢት 16 ቀን በኦስቲን የአየር ሁኔታ ምን ይመስላል | What's the weather like in Austin on March 16? | place: በኦስቲን (back: In Austin); date: በመጋቢት 16 (back: March 16) |
| 7 | 13668 | web_search | how hilly is it in sacramento | በሳክራሜንቶ ምን ያህል ኮረብታዎች አሉ | How many hills are there in Sacramento | query: በሳክራሜንቶ ምን ያህል ኮረብታዎች አሉ |
| 8 | 8581 | list_events | tell me the locations of my [event_name : meetings] for [date : today] | የዛሬ ስብሰባዎቼ የት እንደሚካሄዱ ንገረኝ | Tell me where my meetings are going to be held today | date: የዛሬ (back: Today); event: ስብሰባዎቼ (back: My meetings) |
| 9 | 17122 | send_email | please start an email for my [relation : sister] | እባካችሁ ለእህቴ ኢሜይል ላኩልኝ | Please send me an email to my sister | to: ለእህቴ (back: To my sister) |
| 10 | 16626 | send_email | use email to let [person : chris] know i will be late | ክሪስ እንደምዘገይ ለማሳወቅ ኢሜይል ይጠቀሙ | Use email to let Chris know I'm going to be late | to: ክሪስ (back: Chris) |
| 11 | 742 | play_music | play all the latest [music_genre : pop] songs | የቅርብ ጊዜዎቹን የፖፕ ዘፈኖች ይጫወቱ | Play the latest pop songs | genre: የፖፕ (back: The Pop) |
| 12 | 7529 | create_event | please add my [event_name : birthday] | እባክዎን የልደት ቀኔን ያክሉ | Please add my date of birth | title: የልደት ቀኔን (back: My birthday) |
| 13 | 16204 | send_email | send this message to the [relation : family] group | ይህን መልዕክት ለቤተሰብ ቡድን ይላኩ | Send this message to a family group | to: ለቤተሰብ (back: For the Family) |
| 14 | 12860 | get_route | what time does the next [transport_type : train] leave to [place_name : paris] | ቀጣዩ ባቡር ወደ ፓሪስ የሚነሳው ስንት ሰዓት ነው | What time does the next train depart to Paris | destination: ፓሪስ (back: Paris); mode: ባቡር (back: Train) |
| 15 | 13866 | web_search | what is the highest mountain in asia | በእስያ ውስጥ ከፍተኛው ተራራ የትኛው ነው | What is the highest mountain in Asia? | query: በእስያ ውስጥ ከፍተኛው ተራራ የትኛው ነው |
| 16 | 13009 | web_search | can you give me the details of [place_name : indian] embassy | የህንድ ኤምባሲን ዝርዝር መረጃ ሊሰጡኝ ይችላሉ | Can you give me the details of the Indian Embassy? | query: የህንድ ኤምባሲን ዝርዝር መረጃ ሊሰጡኝ ይችላሉ |
| 17 | 5846 | get_weather | should i bring [weather_descriptor : extra water] with me [date : today] | ዛሬ ተጨማሪ ውሃ ይዤ መምጣት አለብኝ | I have to bring more water today | date: ዛሬ (back: Today) |
| 18 | 16240 | send_email | send email to [relation : husband] to ask for restaurant ideas | የሬስቶራንት ሀሳቦችን ለመጠየቅ ለባልዎ ኢሜል ይላኩ | Send an email to your husband to ask for restaurant ideas | to: ለባልዎ (back: For your husband) |
| 19 | 654 | play_music | i want to listen to some [music_genre : gospel] music | የወንጌል ሙዚቃ ማዳመጥ እፈልጋለሁ | I want to listen to gospel music | genre: የወንጌል (back: The Gospel) |
| 20 | 3109 | play_music | find me a good [music_genre : pop] song | ጥሩ የፖፕ ዘፈን ያግኙልኝ | Find me a good pop song | genre: የፖፕ (back: The Pop) |

| MASSIVE id | English | Amharic (machine) | Back to English (machine) | Dropped because |
|---|---|---|---|---|
| 4690 | can you play music by pink floyd | ሙዚቃውን በፒንክ ፍሎይድ መጫወት ትችላለህ? | Can you play the music on a Pink Floyd? | artist_name not found in the sentence (value "pink floyd", alone "ሮዝ ፍሎይድ") |
| 2217 | i want to hear play that funky music | ያንን አስቂኝ ሙዚቃ መስማት እፈልጋለሁ | I want to hear that funny music | song_name not found in the sentence (value "play that funky music", alone "ያንን አስቂኝ ሙዚቃ ይጫወቱ") |
| 7082 | i need a reminder for my five p. m. meeting | የአምስት ሰዓት ምሽት ስብሰባዬን ለማስታወስ ማሳሰቢያ እፈልጋለሁ | I need a reminder to remember my five o'clock meeting | time not found in the sentence (value "five p. m.", alone "አምስት ሰዓት ማለዳ") |
| 5963 | could you play this song love for me please | እባክህ ይህን ዘፈን ለእኔ ልትጫወትልኝ ትችላለህ? | Can you please play this song for me? | song_name not found in the sentence (value "love", alone "ፍቅር") |
| 9413 | can you put on the next i heart music radio show | የሚቀጥለውን የአልጋ ሙዚቃ ሬዲዮ ፕሮግራም ማስጀመር ትችላለህ? | Can you start a next bed music radio show? | radio_name not found in the sentence (value "next i heart music radio show", alone "ቀጥሎ የልብ ሙዚቃ ሬዲዮ ፕሮግራም") |
| 10057 | what do i need to make pot roast | የሸንኮራ አገዳ ለማዘጋጀት ምን ያስፈልገኛል? | What do I need to make a sugar cane? | food_type not found in the sentence (value "pot roast", alone "የሸንኮራ አተር") |
| 8671 | when is the kiss concert | የፊቶ ሲስ ኮንሰርት መቼ ነው? | When is the Phi To Si Concert? | event_name not found in the sentence (value "kiss concert", alone "ኪስ ኮንሰርት") |
| 5391 | turn on music by seal | ሙዚቃን በሴል ይክፈቱ | Unlock music with a cell phone | artist_name not found in the sentence (value "seal", alone "ፊርማ") |
| 9388 | find the nearest rock station | በአቅራቢያዎ ያለውን የድንጋይ ጣቢያ ያግኙ | Find the nearest quarry | radio_name not found in the sentence (value "rock station", alone "ሮክ ስታሽን") |
| 9223 | turn radio to ninety eight point seven | ሬዲዮውን ወደ ዘጠና ስምንት ሰባት ያዙ | They recorded the radio for ninety-eight hours. | radio_name not found in the sentence (value "ninety eight point seven", alone "ዘጠና ስምንት ሰባት ሴንቲ ግሬድ") |

No-tool replies (English riddle by the experimenter, machine-translated, label set to እንቆቅልሽ by hand):

| English (written) | Amharic (machine) | Back to English (machine) |
|---|---|---|
| Riddle: my house has no door. Answer: an egg. | እንቆቅልሽ፦ ቤቴ በር የለውም። መልስ፦ እንቁላል። | The riddle: My house has no door. The answer: Eggs. |
| Riddle: wherever I go, it follows me. Answer: my shadow. | እንቆቅልሽ፦ የትም ብሄድ ይከተለኛል፡፡ መልስ፡- ጥላዬ፡፡ | The riddle: I follow you wherever you go. The answer: My shadow. |
| Riddle: the more it dries, the wetter it gets. Answer: a towel. | እንቆቅልሽ፦ ይበልጥ እየደረቀ ሲሄድ እርጥብ እየሆነ ይሄዳል። መልስ፦ ፎጣ። | The riddle: The more it dries, the wetter it gets. The answer: Towel. |
| Riddle: it goes up every year and never comes down. Answer: your age. | እንቆቅልሽ፦ በየዓመቱ ከፍ ያለ ይሆናል፤ ወደ ታችም አይወርድም። መልስ፦ ዕድሜህ። | The riddle: It gets higher every year and never goes down. The answer: Your age. |
