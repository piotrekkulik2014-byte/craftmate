# Mapa plików – Craftmate 3.6.14
(plik, linie, główne funkcje; wygenerowane przez cm.py)

```
app/core/app.js                                     183  setup
app/core/bridge.js                                  169  dir, ensure, isAppProvider, status, serve, web
app/core/bridge/cb.py                               319  
app/core/cli.js                                      17  loadJson
app/core/defaults.js                                 99  
app/core/lan.js                                      82  listen, parsePorts, motdText, javaPorts, local, scan, pick
app/core/models.js                                  361  power, localModelRecommendation, baseOf, isLocal, alive, findOllama, ensureOllama, stopOllama
app/core/report.js                                   62  tail, scrub, pack, zip
app/core/runner.js                                  584  kickRemedy, explainKick, pingServer, versionProblem, worldKey
app/core/skin.js                                     63  checkPng, wanted, apply
app/core/team-worker.js                              52  post, safe
app/core/team.js                                    221  plain, sleep, lc, cfgFor, maxExtra, workerRunner, createTeam
app/core/thinker.js                                 431  U3, SIDE, describeAround, lessons, skills, logDecision, systemPrompt
app/core/v2/lib/actions.js                         1273  createActions
app/core/v2/lib/address.js                           62  esc, plLow, stripName, address
app/core/v2/lib/brain.js                            446  createChannels, createBrain
app/core/v2/lib/build.js                            868  houseBlueprint, paletteFor, withState, styledBlueprint, woodOf, logName, cmdBuild, caveFrame
app/core/v2/lib/chat.js                             179  createChat, parseChat, serverNote
app/core/v2/lib/combat.js                           448  createCombat
app/core/v2/lib/commands.js                         294  wood, num, createCommands
app/core/v2/lib/core.js                             716  createCore, selfTest, photo, onChat, situation, needs, routineStep, gameStage
app/core/v2/lib/hot.js                               70  createHot
app/core/v2/lib/instinct.js                         287  createInstinct
app/core/v2/lib/jobs.js                             913  label, run, label, run, label, run, label, run
app/core/v2/lib/knowledge.js                         95  weaponStats, cooldownTicks, dps, durability, describe, isLog, isPlanks, woodType
app/core/v2/lib/kumple.js                            49  lc, share
app/core/v2/lib/map-draw.js                          74  CRC, crc32, chunk, png, colorOf, draw
app/core/v2/lib/map-worker.js                         8  
app/core/v2/lib/move.js                             686  createMove
app/core/v2/lib/ops.js                               98  createOps
app/core/v2/lib/patches.js                           51  rep
app/core/v2/lib/policy.js                            72  createPolicy
app/core/v2/lib/profile.js                           39  
app/core/v2/lib/store.js                             78  createStore, migrateV1
app/core/v2/lib/teach.js                            199  norm, slug, createTeach
app/core/v2/lib/util.js                             173  mkState, cur
app/core/v2/lib/world.js                            785  createWorld
app/core/v2/plugins/cwiczenia.js                     31  
app/core/v2/plugins/oddzial.js                       29  
app/core/v2/plugins/widok.js                        432  
app/core/v2/test/fake.js                            108  makeBot, flat, house
app/core/v2/test/run-all.js                          16  
app/core/v2/test/t1-world.js                        157  
app/core/v2/test/t10-runner.js                      133  T
app/core/v2/test/t11-tools.js                       197  T, sleep, give, can, standable, tree, job
app/core/v2/test/t12-lab.js                         734  T, sleep, give, can, standable, tree, job
app/core/v2/test/t13-commands.js                    271  T, sleep, give, can, standable, tree, job
app/core/v2/test/t14-mistrz.js                      164  T, sleep, give, can, standable, tree, job, yawDir
app/core/v2/test/t15-performance.js                 120  measure, run
app/core/v2/test/t16-341.js                         203  T, sleep, pl, said
app/core/v2/test/t17-341b.js                        200  T, sleep, job, it
app/core/v2/test/t18-fundament.js                    71  T, sleep, it, standable, say, said
app/core/v2/test/t19-wersja.js                       77  T
app/core/v2/test/t2-brain.js                        156  T, mk, sleep, B3cur
app/core/v2/test/t20-drewno.js                       87  T, sleep, job, tree, cut
app/core/v2/test/t21-kopanie.js                      83  T, sleep, ground, job
app/core/v2/test/t22-jedzenie.js                    105  T, sleep, sync, give, cow, job, reset
app/core/v2/test/t23-rudy.js                         83  T, sleep, job, drop
app/core/v2/test/t24-niezawodnosc.js                120  T, sleep, pit, refill
app/core/v2/test/t25-druzyna.js                     137  T, sleep
app/core/v2/test/t26-tak-nie.js                      23  T
app/core/v2/test/t27-roj.js                          58  T
app/core/v2/test/t28-prawo.js                        38  T
app/core/v2/test/t29-instinct.js                     67  T, fake, chat, collect
app/core/v2/test/t3-commands.js                      48  isNight
app/core/v2/test/t4-core.js                          96  T, sleep, standable, say, said, ev
app/core/v2/test/t5-stage3.js                       132  T, sleep, it, standable, say, said
app/core/v2/test/t6-idle.js                          52  sleep, it, say
app/core/v2/test/t7-app.js                          142  T, sleep, P, said, wh
app/core/v2/test/t8-models.js                       177  T, fake
app/core/v2/test/t9-shell.js                        136  T, bump, mkPatch, github
app/main.js                                         224  writeSettings, defaults, merge, withActiveKey, loadSettings, saveSettings, bridgeDir, devDir
app/preload.js                                       33  invoke, on, sub, getSettings, saveSettings, start, stop, restart
app/shell/code.js                                    78  fingerprint, cmpVer, readJson, bakedChannel, chosenChannel, patchInfo, choose, copyCode
app/shell/updates.js                                140  createUpdates
app/ui/i18n.js                                      895  tr, trPart, node, walk
app/ui/index.html                                   582  
app/ui/podglad.html                                 186  el, hhmm, kv, stan, mapa, showAi, showEvent, stanRaz
app/ui/prawo.js                                      13  
app/ui/renderer.js                                  948  moveIndicator, showTab, darker, applyLook, radio, fillLook, readLook, saveLook
app/ui/style.css                                    407  
build/bench-idle.js                                  39  run
build/dmg/rysuj-tlo.py                               19  
build/dmg/ustawienia.py                              34  
build/make-patch.js                                  24  walk
build/prawo.js                                       30  doc, build
build/rysuj-ikone.py                                 48  
build/sprawdz-zgloszenie.js                         153  attachments, download, checkSchem, checkPlugin, checkLog, latest, field, cmpV
build/test-serwer.js                                284  ok, sleep, get, main, finish
build/trim.js                                        43  compact
build/wersja.js                                      91  parse, cmp, highest, readRelease, bump, compute, computeChannel, channelOf
site/index.html                                     530  W, apply, nav, mainUrl, jasUrl, iso, face, css
site/prywatnosc.html                                 96  set
site/regulamin.html                                  88  set
site/wyglad.css                                      87  
.github/ISSUE_TEMPLATE/1-blad.yml                    45  
.github/ISSUE_TEMPLATE/2-pomysl.yml                  20  
.github/ISSUE_TEMPLATE/3-schemat.yml                 28  
.github/ISSUE_TEMPLATE/4-wtyczka.yml                 31  
.github/ISSUE_TEMPLATE/config.yml                     6  
.github/workflows/kanal-kolegi.yml                   54  
.github/workflows/release.yml                       158  
.github/workflows/strona.yml                         34  
.github/workflows/zgloszenia.yml                     47  
```
