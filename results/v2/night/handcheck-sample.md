# Synthetic Swahili rows: hand-check sample

20 selected rows (seeded sample of 1511) and 10 dropped candidates. Source: en-US MASSIVE train rows, translated by TranslatePsy-AfriSLM-0.8B Q8_0. Observations: DATA-NOTES.md.

| # | MASSIVE id | Tool | English (MASSIVE) | Swahili (machine) | Gold arguments |
|---|---|---|---|---|---|
| 1 | 2789 | play_music | can you find the newest song from [artist_name : mgk] | unaweza kupata wimbo mpya kutoka mgk | {"artist":"mgk"} |
| 2 | 836 | get_news | what is latest gossip of [news_topic : holywood] going on | ni porojo gani ya hivi karibuni ya holywood inayoendelea | {"topic":"holywood"} |
| 3 | 5664 | get_weather | do i need to apply [weather_descriptor : sunburn cream] when i go to [place_name : golf club] | je, ninahitaji kutumia krimu ya kuua jua ninapoenda kwenye klabu ya gofu | {"place":"klabu ya gofu"} |
| 4 | 13138 | web_search | what is the name of the tallest man | jina la mtu mrefu zaidi ni nani | {"query":"jina la mtu mrefu zaidi ni nani"} |
| 5 | 16077 | read_email | show latest email from [person : mark] olly | onyesha barua pepe ya hivi karibuni kutoka kwa mark olly | {"sender":"mark"} |
| 6 | 452 | get_news | who is currently leading in the [news_topic : parliamentary election] | ambaye kwa sasa anaongoza katika uchaguzi wa bunge | {"topic":"uchaguzi wa bunge"} |
| 7 | 15751 | read_email | read me the last email from [person : stefan] and oil change | nisomee barua pepe ya mwisho kutoka kwa stefan na mabadiliko ya mafuta | {"sender":"stefan"} |
| 8 | 8405 | list_events | what events do i have for [date : tomorrow] | nina matukio gani ya kesho | {"date":"kesho"} |
| 9 | 16932 | read_email | show last mail from [person : john] | onyesha barua ya mwisho kutoka kwa john | {"sender":"john"} |
| 10 | 5734 | play_music | please play me the [artist_name : michael jackson] song again | tafadhali nipelekee wimbo wa michael jackson tena | {"artist":"michael jackson"} |
| 11 | 12195 | get_route | give me the update on traffic at [place_name : new york] | nipe taarifa za hivi punde kuhusu trafiki huko new york | {"destination":"new york"} |
| 12 | 13398 | web_search | what's going to be the cure for cancer | ni nini kitakachokuwa tiba ya saratani | {"query":"ni nini kitakachokuwa tiba ya saratani"} |
| 13 | 8356 | list_events | when is [event_name : bank holiday] | ni lini ni sikukuu ya benki | {"event":"sikukuu ya benki"} |
| 14 | 14375 | web_search | is it true the gym is seven miles away | je, ni kweli uwanja wa mazoezi uko umbali wa maili saba | {"query":"je, ni kweli uwanja wa mazoezi uko umbali wa maili saba"} |
| 15 | 3147 | play_music | play [artist_name : david bowie] | cheza david bowie | {"artist":"david bowie"} |
| 16 | 7021 | list_events | show me reminders on [date : tomorrow] | niwape mawaidha ya kesho | {"date":"kesho"} |
| 17 | 15779 | send_email | email to [person : matthew] with content project finished send me invoice please | email kwa matthew na maudhui mradi umekamilika nitumie ankara tafadhali | {"to":"matthew"} |
| 18 | 2411 | get_time | what's the time in [place_name : london] | ni saa ngapi katika london | {"place":"london"} |
| 19 | 742 | play_music | play all the latest [music_genre : pop] songs | kucheza nyimbo zote za pop za hivi karibuni | {"genre":"pop"} |
| 20 | 16651 | read_email | how many times did [person : ben] email me | ben alinitumia barua pepe mara ngapi | {"sender":"ben"} |

| MASSIVE id | English | Swahili (machine) | Dropped because |
|---|---|---|---|
| 8093 | where the meeting will be | ambapo mkutano utakuwa | event_name not found in the sentence (value "meeting", alone "kukutana") |
| 5271 | latest finance news | habari za hivi karibuni za kifedha | news_topic not found in the sentence (value "finance", alone "fedha") |
| 16958 | start email to client | anza barua pepe kwa mteja | duplicate of another training request |
| 1996 | can you open beatles | unaweza kufungua beatles | duplicate of another training request |
| 632 | notify me when there's news on the dakota pipeline | niambie wakati kuna habari juu ya bomba la Dakota | news_topic not found in the sentence (value "dakota pipeline", alone "mabomba ya Dakota") |
| 2716 | purple haze | ukungu wa zambarau | song_name not found in the sentence (value "purple haze", alone "ukungu wa zambarau") |
| 9446 | play my usher radio station | cheza kituo changu cha redio cha Usheri | radio_name not found in the sentence (value "usher", alone "Usheri") |
| 9390 | put the radio on and play radio two | washa redio na ucheze redio mbili | radio_name not found in the sentence (value "radio two", alone "redio mbili") |
| 1274 | can you confirm that my meeting for tomorrow has been canceled | unaweza kuthibitisha kuwa mkutano wangu wa kesho umefutwa | event_name not found in the sentence (value "meeting", alone "kukutana") |
| 683 | can you play my last song | unaweza kucheza wimbo wangu wa mwisho | song_name not found in the sentence (value "last song", alone "wimbo wa mwisho") |
