// Lämnar tillbaka kontrollen till webbläsaren mitt i ett långt arbete, så
// att den hinner måla om och ta emot indata innan nästa bit körs.
//
// Låg härifrån tidigare i src/app.js, där bara recompute() använde den.
// Flyttad hit 2026-12-28 när src/dataLoad.js också behövde den (chunkad
// prepareBuildings), så att det bara finns EN implementation att hålla reda
// på — och framför allt bara ett ställe där motiveringen nedan står.
//
// MessageChannel, inte setTimeout(0), med flit: webbläsare klämmer
// setTimeout i BAKGRUNDSFLIKAR till >=1000 ms per tick. Det orsakade en
// uppmätt 40–70 s regression; se noteringen i app.js git-historik.
//
// Köandet finns för att flera arbeten kan ligga och yielda samtidigt (en
// laddning och en omberäkning). En enda onmessage-hanterare som skrivs över
// skulle då tappa ett resolve och låsa det ena arbetet för alltid. Portarna
// levererar i samma ordning som de postas, så FIFO räcker.
const channel = new MessageChannel();
const pending = [];
channel.port1.onmessage = () => {
  const resolve = pending.shift();
  if (resolve) resolve();
};

export function yieldToBrowser() {
  return new Promise((resolve) => {
    pending.push(resolve);
    channel.port2.postMessage(null);
  });
}
