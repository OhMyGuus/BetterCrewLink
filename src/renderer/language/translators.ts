import type languages from './languages';

const credits: Partial<Record<keyof typeof languages, string>> = {
	ar: 'Achsan4, lamjed001',
	az: 'Khan27',
	ca: 'ElBusAlv, nyanya4444',
	cs: 'Tiquis, fajnyCreeper',
	de: 'KadenBiel, SirBuvex, Jeddunk',
	eo: 'Ajno, canicjusz',
	es: 'LukehTM, MrAngelos6, vexot',
	fr: 'adofou, ClementRoyer, MrAngelos6',
	hu: 'boboooka1',
	id: 'laneGL',
	it: 'gdar463',
	ja: 'Aorin, Sakurai00, rinsuki',
	ko: 'dnse',
	nl: 'OhMyGuus',
	no: '7rst1',
	pl: 'xFixuuu, KumpelStachu, canicjusz',
	pt: 'vb-03',
	pt_BR: 'MatadorProBr',
	ru: 'XRevan86, Xoyn',
	sk: 'KaldonM, Steby5',
	sl: 'Steby5',
	sv: 'NoikzGaming',
	tt: '19082004amir, morewaves',
	uk: 'XRevan86',
	zh_CN: 'SyameimaruZheng',
	zh_TW: 'narihira2000',
};

export function translators(language: string): string | undefined {
	return Object.hasOwn(credits, language) ? credits[language as keyof typeof credits] : undefined;
}
