// Drawings, as SVG. They are markup I wrote, not content from the questions file.

const markup = (text) => {
  const template = document.createElement('template');
  template.innerHTML = text.trim();
  return template.content.firstElementChild;
};

/** Three windows of a night bus. Aunty is on the phone and everybody is listening. With `alone`, only her window. */
export const gossipScene = ({ alone = false } = {}) => markup(`
<svg class="gossip-art${alone ? ' alone' : ''}" viewBox="${alone ? '548 12 544 454' : '0 0 1640 500'}" aria-hidden="true">
  <defs>
    <clipPath id="w1"><rect x="40" y="24" width="480" height="430" rx="46"/></clipPath>
    <clipPath id="w2"><rect x="560" y="24" width="520" height="430" rx="46"/></clipPath>
    <clipPath id="w3"><rect x="1120" y="24" width="480" height="430" rx="46"/></clipPath>
    <g id="lights">
      <circle cx="90" cy="120" r="34" fill="#f3a712" opacity=".5"/><circle cx="210" cy="190" r="22" fill="#ff6fb1" opacity=".45"/>
      <circle cx="330" cy="90" r="28" fill="#4aaeff" opacity=".4"/><circle cx="470" cy="160" r="40" fill="#f3a712" opacity=".35"/>
      <circle cx="620" cy="110" r="24" fill="#3ccb6c" opacity=".45"/><circle cx="740" cy="210" r="32" fill="#ff9a2e" opacity=".45"/>
      <circle cx="890" cy="80" r="26" fill="#ff6fb1" opacity=".35"/><circle cx="1010" cy="180" r="36" fill="#4aaeff" opacity=".35"/>
      <circle cx="1150" cy="120" r="30" fill="#f3a712" opacity=".5"/><circle cx="1290" cy="200" r="22" fill="#3ccb6c" opacity=".4"/>
      <circle cx="1420" cy="100" r="34" fill="#ff9a2e" opacity=".4"/><circle cx="1560" cy="170" r="26" fill="#ff6fb1" opacity=".4"/>
    </g>
  </defs>
  <g class="windows">
    <rect x="28" y="12" width="504" height="454" rx="56" fill="#160a10"/><rect x="548" y="12" width="544" height="454" rx="56" fill="#160a10"/><rect x="1108" y="12" width="504" height="454" rx="56" fill="#160a10"/>
    <g clip-path="url(#w1)"><rect x="40" y="24" width="480" height="430" fill="#231a4a"/><g class="city"><use href="#lights"/><use href="#lights" x="1640"/></g></g>
    <g clip-path="url(#w2)"><rect x="560" y="24" width="520" height="430" fill="#231a4a"/><g class="city"><use href="#lights"/><use href="#lights" x="1640"/></g></g>
    <g clip-path="url(#w3)"><rect x="1120" y="24" width="480" height="430" fill="#231a4a"/><g class="city"><use href="#lights"/><use href="#lights" x="1640"/></g></g>
  </g>

  <!-- The uncle who is pretending to read -->
  <g clip-path="url(#w1)"><g class="listener">
    <path d="M150 470c0-92 60-134 142-134s146 42 146 134z" fill="#4b7f72"/><path d="M262 336h64l-32 46z" fill="#8d5636"/>
    <ellipse cx="296" cy="240" rx="82" ry="98" fill="#a86a44"/><path d="M212 226c-8-94 44-126 92-120 60 6 84 48 74 112-12-40-34-58-80-60-44-2-74 18-86 68z" fill="#d9d3c7"/>
    <circle cx="212" cy="250" r="19" fill="#a86a44"/><path d="M252 288c26-18 66-18 92 0-22 10-70 12-92 0z" fill="#d9d3c7"/>
    <g fill="#fff"><ellipse cx="272" cy="236" rx="21" ry="17"/><ellipse cx="334" cy="236" rx="21" ry="17"/></g><g fill="#1c0d1a"><circle cx="285" cy="236" r="9"/><circle cx="347" cy="236" r="9"/></g>
    <path d="M250 206l42-6M316 200l42 6" stroke="#8b8378" stroke-width="9" stroke-linecap="round"/>
    <path d="M150 396l140-28 140 28v90H150z" fill="#efe6d2"/><path d="M290 368v110M172 416l96-18M172 440l96-18M312 398l96 18M312 422l96 18" stroke="#8b8378" stroke-width="7"/>
  </g></g>

  <!-- Aunty -->
  <g clip-path="url(#w2)"><g class="aunty">
    <path d="M620 480c0-104 72-150 190-150s200 46 200 150z" fill="#d42a78"/><path d="M700 480c10-80 90-140 214-128 66 24 96 70 96 128z" fill="#f3a712"/><path d="M716 480c14-70 90-118 200-112" fill="none" stroke="#8a1550" stroke-width="10"/>
    <circle cx="905" cy="172" r="60" fill="#1d1016"/><g fill="#fffaf0"><circle cx="862" cy="128" r="14"/><circle cx="882" cy="112" r="14"/><circle cx="906" cy="106" r="14"/><circle cx="930" cy="112" r="14"/><circle cx="950" cy="128" r="14"/><circle cx="962" cy="150" r="14"/></g>
    <path d="M768 316h90v44c-26 24-64 24-90 0z" fill="#8f5533"/><ellipse cx="806" cy="222" rx="94" ry="112" fill="#b5754b"/>
    <path d="M712 214c-10-92 44-136 108-130 58 4 90 50 86 128-14-54-52-82-100-86-46 4-82 30-94 88z" fill="#1d1016"/>
    <circle cx="804" cy="164" r="9" fill="#c4161c"/><circle cx="892" cy="268" r="13" fill="#ffd34d"/><circle cx="892" cy="294" r="9" fill="#ffd34d"/>
    <g fill="none" stroke="#1d1016" stroke-width="7"><rect x="734" y="198" width="60" height="46" rx="20" fill="#fff"/><rect x="812" y="198" width="60" height="46" rx="20" fill="#fff"/><path d="M794 218h18"/></g>
    <g fill="#1c0d1a"><circle cx="762" cy="222" r="9"/><circle cx="840" cy="222" r="9"/></g>
    <path d="M730 180q32-22 62-4M814 176q32-18 62 4" fill="none" stroke="#1d1016" stroke-width="9" stroke-linecap="round"/>
    <g class="mouth"><ellipse cx="800" cy="288" rx="27" ry="21" fill="#5c1020"/><path d="M778 280q22-10 44 0" fill="#fff"/></g>
    <g><path d="M596 470c-6-90 22-150 76-186l44 40c-44 40-52 90-50 146z" fill="#b5754b"/><path d="M606 400l72 14M602 424l70 12" stroke="#ffd34d" stroke-width="11"/><rect x="664" y="176" width="38" height="132" rx="10" fill="#111" transform="rotate(8 683 242)"/><path d="M652 250q34-14 62 4M650 276q34-10 60 6M654 300q30-6 54 6" stroke="#b5754b" stroke-width="20" stroke-linecap="round" fill="none"/></g>
  </g></g>

  <!-- The girl who has taken one earphone out -->
  <g clip-path="url(#w3)"><g class="listener late">
    <path d="M1200 480c0-92 58-138 152-138s152 46 152 138z" fill="#4a4fc4"/><path d="M1262 190c-20 110-26 190-6 250h200c22-74 12-170-10-250z" fill="#24131c"/>
    <path d="M1320 330h70v40c-22 20-48 20-70 0z" fill="#8f5533"/><ellipse cx="1352" cy="236" rx="80" ry="98" fill="#c0845a"/>
    <path d="M1268 236c-6-96 34-138 88-138s96 42 84 138c-14-52-42-82-78-88-40 8-78 34-94 88z" fill="#24131c"/>
    <g fill="#fff"><ellipse cx="1316" cy="238" rx="22" ry="19"/><ellipse cx="1382" cy="238" rx="22" ry="19"/></g><g fill="#1c0d1a"><circle cx="1302" cy="238" r="10"/><circle cx="1368" cy="238" r="10"/></g>
    <path d="M1292 204q22-12 44-2M1362 202q22-10 44 2" fill="none" stroke="#24131c" stroke-width="8" stroke-linecap="round"/>
    <ellipse cx="1346" cy="296" rx="13" ry="16" fill="#5c1020"/><circle cx="1434" cy="252" r="9" fill="#fff"/><path d="M1434 260c4 60-8 120-32 190M1276 420c-20-20-22-50-10-74" stroke="#fff" stroke-width="5" fill="none"/>
  </g></g>
  <g stroke="#c9c2b8" stroke-width="13" opacity=".92"><path d="M40 392h480M560 392h520M1120 392h480"/><path d="M40 428h480M560 428h520M1120 428h480"/></g>
</svg>`);

export const bubble = () => markup(`
<svg class="bubble" viewBox="0 0 300 190" aria-hidden="true">
  <path d="M40 12h216c24 0 34 12 34 32v76c0 22-12 32-34 32H118l-62 34 12-34H40c-22 0-32-12-32-32V44c0-20 10-32 32-32z" fill="#fffaf0" stroke="#221642" stroke-width="7" stroke-linejoin="round"/>
  <g class="blah" fill="none" stroke="#221642" stroke-width="13" stroke-linecap="round"><path d="M54 82q12-34 24 0t24 0"/><path d="M130 82q12-34 24 0t24 0"/><path d="M206 82q12-34 24 0t20 0"/></g>
</svg>`);

/** The last bus, seen from the side. */
export const bus = () => markup(`
<svg class="bus" viewBox="0 0 220 110" aria-hidden="true">
  <rect x="4" y="8" width="208" height="78" rx="14" fill="#ffeccb"/><path d="M4 58h208v14a14 14 0 0 1-14 14H18A14 14 0 0 1 4 72z" fill="#a9141c"/><path d="M4 52h208v6H4z" fill="#f3a712"/>
  <g fill="#231a4a"><rect x="16" y="20" width="32" height="26" rx="5"/><rect x="54" y="20" width="32" height="26" rx="5"/><rect x="92" y="20" width="32" height="26" rx="5"/><rect x="130" y="20" width="26" height="26" rx="5"/><rect x="180" y="20" width="26" height="30" rx="5"/></g>
  <rect x="161" y="20" width="14" height="60" rx="3" fill="#7a0b13"/><rect x="204" y="62" width="9" height="10" rx="3" fill="#ffd34d"/>
  <g fill="#160a10"><circle cx="50" cy="88" r="17"/><circle cx="166" cy="88" r="17"/></g><g fill="#c9c2b8"><circle cx="50" cy="88" r="7"/><circle cx="166" cy="88" r="7"/></g>
</svg>`);
