(function (root) {
  'use strict';
  const countries = ('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW').split(' ');
  const genders = ['woman', 'man', 'nonbinary', 'other', 'undisclosed'];
  const validNationality = code => countries.includes(code);
  const validGender = gender => genders.includes(gender);
  const valid = (nationality, gender) => validNationality(nationality) && validGender(gender);
  const flag = code => [...code].map(letter => String.fromCodePoint(0x1F1E6 + letter.charCodeAt(0) - 65)).join('');
  const searchText = value => value.normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[\p{P}\s]+/gu, ' ').trim().toLowerCase();

  function createCountryPicker({ input, list, selectedFlag, empty }) {
    let names = [];
    let selected = '';
    let options = [];
    let active = -1;

    function setActive(index) {
      if (active >= 0) options[active]?.setAttribute('aria-selected', 'false');
      active = index;
      const option = options[active];
      if (option) {
        option.setAttribute('aria-selected', 'true');
        input.setAttribute('aria-activedescendant', option.id);
        option.scrollIntoView?.({ block: 'nearest' });
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    }

    function close() {
      setActive(-1);
      list.hidden = true;
      empty.hidden = true;
      input.setAttribute('aria-expanded', 'false');
    }

    function setValue(code) {
      const country = names.find(country => country.code === code);
      selected = country?.code || '';
      input.value = country?.name || '';
      input.removeAttribute('aria-invalid');
      selectedFlag.textContent = selected ? flag(selected) : '';
      close();
    }

    function getValue() {
      const query = searchText(input.value);
      const exact = names.filter(country => country.search === query);
      if (exact.some(country => country.code === selected)) return selected;
      return exact.length === 1 ? exact[0].code : '';
    }

    function showOptions(query = searchText(input.value)) {
      const prefix = names.filter(country => country.search.startsWith(query));
      const other = names.filter(country => country.search.includes(query) && !country.search.startsWith(query));
      const document = input.ownerDocument;
      setActive(-1);
      options = [...prefix, ...other].map(country => {
        const option = document.createElement('li');
        option.id = `profile-country-${country.code}`;
        option.dataset.country = country.code;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        const icon = document.createElement('span');
        icon.className = 'country-flag';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = flag(country.code);
        option.append(icon, country.name);
        return option;
      });
      list.replaceChildren(...options);
      list.scrollTop = 0;
      list.hidden = options.length === 0;
      empty.hidden = options.length > 0;
      input.setAttribute('aria-expanded', String(options.length > 0));
    }

    function showCurrent() {
      const current = getValue();
      showOptions(current ? '' : undefined);
      if (current) setActive(options.findIndex(option => option.dataset.country === current));
    }

    input.addEventListener('click', () => {
      if (!list.hidden || !empty.hidden) return;
      if (getValue()) input.select();
      showCurrent();
    });
    input.addEventListener('blur', close);
    input.addEventListener('input', () => {
      input.removeAttribute('aria-invalid');
      selectedFlag.textContent = '';
      showOptions();
    });
    input.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Escape' && (!list.hidden || !empty.hidden)) {
        event.preventDefault();
        event.stopPropagation();
        if (selected) setValue(selected);
        else close();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (list.hidden) showCurrent();
        if (!options.length) return;
        const next = event.key === 'ArrowDown' ? active + 1 : active < 0 ? options.length - 1 : active - 1;
        setActive(Math.min(options.length - 1, Math.max(0, next)));
      } else if (event.key === 'Enter' && !list.hidden) {
        event.preventDefault();
        const code = options[active]?.dataset.country || getValue() || options[0].dataset.country;
        setValue(code);
      }
    });
    list.addEventListener('mousedown', event => { if (event.target.closest('[data-country]')) event.preventDefault(); });
    list.addEventListener('click', event => {
      const option = event.target.closest('[data-country]');
      if (option) setValue(option.dataset.country);
    });

    function localise(locale) {
      const code = getValue();
      const display = new Intl.DisplayNames(locale, { type: 'region' });
      const order = new Intl.Collator(locale);
      names = countries.map(code => {
        const name = display.of(code);
        return { code, name, search: searchText(name) };
      }).sort((a, b) => order.compare(a.name, b.name));
      if (code) setValue(code);
      else if (!list.hidden || !empty.hidden) showOptions();
    }

    return { close, getValue, localise, setValue };
  }

  root.TennisSlicePopProfile = Object.freeze({ valid, validNationality, validGender, flag, createCountryPicker });
})(globalThis);
