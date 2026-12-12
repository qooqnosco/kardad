import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  MapPin,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { toPersianDigits } from '../utils/validation';

export const IRAN_PROVINCES_CITIES: Record<string, readonly string[]> = {
  'آذربایجان شرقی': [
    'آذرشهر',
    'اسکو',
    'اهر',
    'ایلخچی',
    'باسمنج',
    'بستان‌آباد',
    'بناب',
    'تبریز',
    'تسوج',
    'جلفا',
    'خسروشاه',
    'سراب',
    'سردرود',
    'سهند',
    'شبستر',
    'صوفیان',
    'عجب‌شیر',
    'کلیبر',
    'مراغه',
    'مرند',
    'ملکان',
    'ممقان',
    'میانه',
    'ورزقان',
    'هادی‌شهر',
    'هریس',
    'هشترود',
    'هوراند',
  ],
  'آذربایجان غربی': [
    'ارومیه',
    'اشنویه',
    'بوکان',
    'پلدشت',
    'پیرانشهر',
    'تکاب',
    'چالدران',
    'چایپاره',
    'خوی',
    'سردشت',
    'سلماس',
    'شاهین‌دژ',
    'شوط',
    'قره‌ضیاءالدین',
    'ماکو',
    'مهاباد',
    'میاندوآب',
    'نقده',
  ],
  'اردبیل': [
    'اردبیل',
    'اصلاندوز',
    'انگوت',
    'بیله‌سوار',
    'پارس‌آباد',
    'خلخال',
    'سرعین',
    'کوثر',
    'گرمی',
    'مشگین‌شهر',
    'نمین',
    'نیر',
  ],
  'اصفهان': [
    'آران و بیدگل',
    'اردستان',
    'اصفهان',
    'باغ‌بهادران',
    'برخوار',
    'بوئین و میاندشت',
    'بهارستان',
    'تیران و کرون',
    'چادگان',
    'خمینی‌شهر',
    'خوانسار',
    'خور و بیابانک',
    'دولت‌آباد',
    'دهاقان',
    'درچه',
    'زرین‌شهر',
    'سمیرم',
    'شاهین‌شهر',
    'شهرضا',
    'فلاورجان',
    'فولادشهر',
    'فریدن',
    'فریدون‌شهر',
    'کاشان',
    'گلپایگان',
    'لنجان',
    'مبارکه',
    'میمه',
    'نائین',
    'نجف‌آباد',
    'نطنز',
    'ورزنه',
    'هرند',
  ],
  'البرز': [
    'اشتهارد',
    'چهارباغ',
    'ساوجبلاغ',
    'طالقان',
    'فردیس',
    'کرج',
    'کمال‌شهر',
    'کوهسار',
    'گرمدره',
    'ماهدشت',
    'محمدشهر',
    'مشکین‌دشت',
    'نظرآباد',
    'هشتگرد',
  ],
  'ایلام': [
    'آبدانان',
    'ایلام',
    'ایوان',
    'بدره',
    'چرداول',
    'چوار',
    'دره‌شهر',
    'دهلران',
    'سرابله',
    'سیروان',
    'ملکشاهی',
    'مهران',
    'هلیلان',
  ],
  'بوشهر': [
    'برازجان',
    'بندر دیلم',
    'بندر دیر',
    'بندر ریگ',
    'بندر کنگان',
    'بندر گناوه',
    'بوشهر',
    'تنگستان',
    'جم',
    'خارک',
    'خورموج',
    'دشتستان',
    'دشتی',
    'عسلویه',
    'کاکی',
  ],
  'تهران': [
    'آبسرد',
    'اسلام‌شهر',
    'اندیشه',
    'باغستان',
    'باقرشهر',
    'بومهن',
    'پاکدشت',
    'پردیس',
    'پرند',
    'پیشوا',
    'تجریش',
    'تهران',
    'چهاردانگه',
    'حسن‌آباد',
    'دماوند',
    'رباط‌کریم',
    'رودهن',
    'ری',
    'شاهدشهر',
    'شریف‌آباد',
    'شمیرانات',
    'شهریار',
    'صباشهر',
    'صفادشت',
    'فرون‌آباد',
    'فیروزکوه',
    'قدس',
    'قرچک',
    'کهریزک',
    'لواسان',
    'ملارد',
    'نسیم‌شهر',
    'نصیرشهر',
    'وحیدیه',
    'ورامین',
  ],
  'چهارمحال و بختیاری': [
    'اردل',
    'بروجن',
    'بن',
    'جونقان',
    'خانمیرزا',
    'سامان',
    'شهرکرد',
    'شلمزار',
    'فارسان',
    'فرخ‌شهر',
    'فلارد',
    'کوهرنگ',
    'کیار',
    'لردگان',
    'هفشجان',
  ],
  'خراسان جنوبی': [
    'بشرویه',
    'بیرجند',
    'خوسف',
    'درمیان',
    'زیرکوه',
    'سرایان',
    'سربیشه',
    'طبس',
    'فردوس',
    'قائن',
    'نهبندان',
  ],
  'خراسان رضوی': [
    'باخرز',
    'بجستان',
    'بردسکن',
    'تایباد',
    'تربت جام',
    'تربت حیدریه',
    'جغتای',
    'جوین',
    'چناران',
    'خلیل‌آباد',
    'خواف',
    'خوشاب',
    'داورزن',
    'درگز',
    'رشتخوار',
    'زاوه',
    'زبرخان',
    'سبزوار',
    'سرخس',
    'شاندیز',
    'صالح‌آباد',
    'طرقبه',
    'فریمان',
    'فیروزه',
    'قوچان',
    'کاشمر',
    'کلات',
    'کوهسرخ',
    'گلبهار',
    'گناباد',
    'مشهد',
    'مه‌ولات',
    'نیشابور',
  ],
  'خراسان شمالی': [
    'آشخانه',
    'اسفراین',
    'بجنورد',
    'جاجرم',
    'راز و جرگلان',
    'سملقان',
    'شیروان',
    'فاروج',
    'گرمه',
    'مانه و سملقان',
  ],
  'خوزستان': [
    'آبادان',
    'آغاجاری',
    'امیدیه',
    'اندیکا',
    'اندیمشک',
    'اهواز',
    'ایذه',
    'باغ‌ملک',
    'باوی',
    'بندر امام خمینی',
    'بندر ماهشهر',
    'بهبهان',
    'حمیدیه',
    'خرمشهر',
    'دزفول',
    'دشت آزادگان',
    'رامشیر',
    'رامهرمز',
    'سوسنگرد',
    'شادگان',
    'شوش',
    'شوشتر',
    'کارون',
    'گتوند',
    'لالی',
    'مسجدسلیمان',
    'هفتکل',
    'هندیجان',
    'هویزه',
  ],
  'زنجان': [
    'آب‌بر',
    'ابهر',
    'ایجرود',
    'خدابنده',
    'خرمدره',
    'زنجان',
    'سلطانیه',
    'طارم',
    'قیدار',
    'ماه‌نشان',
    'هیدج',
  ],
  'سمنان': [
    'آرادان',
    'ایوانکی',
    'بسطام',
    'دامغان',
    'سرخه',
    'سمنان',
    'شاهرود',
    'شهمیرزاد',
    'گرمسار',
    'مهدی‌شهر',
    'میامی',
  ],
  'سیستان و بلوچستان': [
    'ایرانشهر',
    'بمپور',
    'تفتان',
    'چابهار',
    'خاش',
    'دشتیاری',
    'دلگان',
    'راسک',
    'زابل',
    'زاهدان',
    'زرآباد',
    'زهک',
    'سراوان',
    'سرباز',
    'سیب و سوران',
    'فنوج',
    'قصرقند',
    'کنارک',
    'گلشن',
    'لاشار',
    'مهرستان',
    'میرجاوه',
    'نیک‌شهر',
    'نیمروز',
    'هامون',
    'هیرمند',
  ],
  'فارس': [
    'آباده',
    'ارسنجان',
    'استهبان',
    'اقلید',
    'اوز',
    'بختگان',
    'بوانات',
    'بیضا',
    'پاسارگاد',
    'جهرم',
    'خرامه',
    'خرم‌بید',
    'خفر',
    'خنج',
    'داراب',
    'رستم',
    'زرقان',
    'زرین‌دشت',
    'سپیدان',
    'سرچهان',
    'سروستان',
    'صدرا',
    'شیراز',
    'فراشبند',
    'فسا',
    'فیروزآباد',
    'قیر و کارزین',
    'کازرون',
    'کوار',
    'کوه‌چنار',
    'گراش',
    'لار',
    'لامرد',
    'مرودشت',
    'ممسنی',
    'مهر',
    'نورآباد',
    'نی‌ریز',
  ],
  'قزوین': [
    'آبیک',
    'آوج',
    'البرز',
    'الوند',
    'بوئین‌زهرا',
    'تاکستان',
    'شال',
    'قزوین',
    'محمدیه',
    'محمودآباد نمونه',
  ],
  'قم': ['جعفریه', 'دستجرد', 'سلفچگان', 'قم', 'قنوات', 'کهک'],
  'کردستان': [
    'بانه',
    'بیجار',
    'دهگلان',
    'دیواندره',
    'سروآباد',
    'سقز',
    'سنندج',
    'قروه',
    'کامیاران',
    'مریوان',
  ],
  'کرمان': [
    'ارزوئیه',
    'انار',
    'بافت',
    'بردسیر',
    'بم',
    'جیرفت',
    'رابر',
    'راور',
    'رفسنجان',
    'رودبار جنوب',
    'ریگان',
    'زرند',
    'سیرجان',
    'شهربابک',
    'عنبرآباد',
    'فاریاب',
    'فهرج',
    'قلعه‌گنج',
    'کرمان',
    'کوهبنان',
    'کهنوج',
    'ماهان',
    'منوجان',
    'نرماشیر',
  ],
  'کرمانشاه': [
    'اسلام‌آباد غرب',
    'پاوه',
    'ثلاث باباجانی',
    'جوانرود',
    'دالاهو',
    'روانسر',
    'سرپل ذهاب',
    'سنقر',
    'صحنه',
    'قصر شیرین',
    'کرمانشاه',
    'کنگاور',
    'گیلانغرب',
    'هرسین',
  ],
  'کهگیلویه و بویراحمد': [
    'باشت',
    'بویراحمد',
    'بهمئی',
    'چرام',
    'دنا',
    'دهدشت',
    'دوگنبدان',
    'سی‌سخت',
    'کهگیلویه',
    'گچساران',
    'لنده',
    'لیکک',
    'مارگون',
    'یاسوج',
  ],
  'گلستان': [
    'آزادشهر',
    'آق‌قلا',
    'بندر ترکمن',
    'بندر گز',
    'رامیان',
    'علی‌آباد کتول',
    'فاضل‌آباد',
    'کردکوی',
    'کلاله',
    'گالیکش',
    'گرگان',
    'گمیشان',
    'گنبد کاووس',
    'مراوه‌تپه',
    'مینودشت',
  ],
  'گیلان': [
    'آستارا',
    'آستانه اشرفیه',
    'املش',
    'بندر انزلی',
    'تالش',
    'خمام',
    'رشت',
    'رضوانشهر',
    'رودبار',
    'رودسر',
    'سیاهکل',
    'شفت',
    'صومعه‌سرا',
    'فومن',
    'کلاچای',
    'کیاشهر',
    'لاهیجان',
    'لنگرود',
    'ماسال',
    'منجیل',
  ],
  'لرستان': [
    'ازنا',
    'الشتر',
    'الیگودرز',
    'بروجرد',
    'پلدختر',
    'چگنی',
    'خرم‌آباد',
    'دلفان',
    'دورود',
    'رومشکان',
    'سلسله',
    'کوهدشت',
    'نورآباد',
  ],
  'مازندران': [
    'آمل',
    'بابل',
    'بابلسر',
    'بهشهر',
    'تنکابن',
    'جویبار',
    'چالوس',
    'رامسر',
    'ساری',
    'سوادکوه',
    'سوادکوه شمالی',
    'سیمرغ',
    'عباس‌آباد',
    'فریدونکنار',
    'قائم‌شهر',
    'کلاردشت',
    'گلوگاه',
    'محمودآباد',
    'میاندورود',
    'نکا',
    'نور',
    'نوشهر',
  ],
  'مرکزی': [
    'آشتیان',
    'اراک',
    'تفرش',
    'خمین',
    'خنداب',
    'دلیجان',
    'زرندیه',
    'ساوه',
    'شازند',
    'فراهان',
    'کمیجان',
    'مأمونیه',
    'محلات',
    'مهاجران',
  ],
  'هرمزگان': [
    'ابوموسی',
    'بستک',
    'بشاگرد',
    'بندر خمیر',
    'بندر عباس',
    'بندر لنگه',
    'پارسیان',
    'جاسک',
    'حاجی‌آباد',
    'رودان',
    'سیریک',
    'قشم',
    'کیش',
    'میناب',
  ],
  'همدان': [
    'اسدآباد',
    'بهار',
    'تویسرکان',
    'درگزین',
    'رزن',
    'فامنین',
    'کبودرآهنگ',
    'ملایر',
    'نهاوند',
    'همدان',
  ],
  'یزد': [
    'ابرکوه',
    'اردکان',
    'اشکذر',
    'بافق',
    'بهاباد',
    'تفت',
    'خاتم',
    'زارچ',
    'مروست',
    'مهریز',
    'میبد',
    'یزد',
  ],
};

export const IRAN_PROVINCES: readonly string[] = Object.keys(IRAN_PROVINCES_CITIES);

function normalizePersianText(value: string): string {
  return value
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findCanonicalProvince(rawProvince: string): string | null {
  const target = normalizePersianText(rawProvince || '');
  if (!target) return null;
  for (const province of IRAN_PROVINCES) {
    if (normalizePersianText(province) === target) {
      return province;
    }
  }
  return null;
}

export function getCitiesForProvince(rawProvince: string): readonly string[] {
  const canonical = findCanonicalProvince(rawProvince);
  if (!canonical) return [];
  return IRAN_PROVINCES_CITIES[canonical] ?? [];
}

export interface IranProvinceCitySelectProps {
  province: string;
  city: string;
  onChange: (next: { province: string; city: string }) => void;
  provinceId?: string;
  cityId?: string;
  provinceLabel?: string;
  cityLabel?: string;
  disabled?: boolean;
}

export const IranProvinceCitySelect: FC<IranProvinceCitySelectProps> = ({
  province,
  city,
  onChange,
  provinceId = 'iran-province-select',
  cityId = 'iran-city-select',
  provinceLabel = 'استان',
  cityLabel = 'شهر',
  disabled = false,
}) => {
  const [openMenu, setOpenMenu] = useState<'province' | 'city' | null>(null);
  const [provinceQuery, setProvinceQuery] = useState('');
  const [cityQuery, setCityQuery] = useState('');

  const provinceBoxRef = useRef<HTMLDivElement>(null);
  const cityBoxRef = useRef<HTMLDivElement>(null);
  const provinceSearchRef = useRef<HTMLInputElement>(null);
  const citySearchRef = useRef<HTMLInputElement>(null);

  const canonicalProvince = useMemo(
    () => findCanonicalProvince(province),
    [province]
  );

  const displayProvince = canonicalProvince ?? province.trim();

  const provinceOptions = useMemo(() => {
    const base = [...IRAN_PROVINCES];
    if (displayProvince && !canonicalProvince) {
      base.unshift(displayProvince);
    }
    return base;
  }, [displayProvince, canonicalProvince]);

  const filteredProvinces = useMemo(() => {
    const q = normalizePersianText(provinceQuery);
    if (!q) return provinceOptions;
    return provinceOptions.filter((item) =>
      normalizePersianText(item).includes(q)
    );
  }, [provinceOptions, provinceQuery]);

  const rawCities = useMemo(
    () => getCitiesForProvince(displayProvince),
    [displayProvince]
  );

  const canonicalCity = useMemo(() => {
    const target = normalizePersianText(city || '');
    if (!target) return null;
    for (const item of rawCities) {
      if (normalizePersianText(item) === target) return item;
    }
    return null;
  }, [city, rawCities]);

  const displayCity = canonicalCity ?? city.trim();

  const cityOptions = useMemo(() => {
    const base = [...rawCities];
    if (displayCity && !canonicalCity) {
      base.unshift(displayCity);
    }
    return base;
  }, [rawCities, displayCity, canonicalCity]);

  const filteredCities = useMemo(() => {
    const q = normalizePersianText(cityQuery);
    if (!q) return cityOptions;
    return cityOptions.filter((item) =>
      normalizePersianText(item).includes(q)
    );
  }, [cityOptions, cityQuery]);

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (ev: MouseEvent) => {
      const target = ev.target as Node;
      const inProvince = provinceBoxRef.current?.contains(target);
      const inCity = cityBoxRef.current?.contains(target);
      if (!inProvince && !inCity) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  useEffect(() => {
    if (openMenu === 'province') {
      requestAnimationFrame(() => provinceSearchRef.current?.focus());
    } else if (openMenu === 'city') {
      requestAnimationFrame(() => citySearchRef.current?.focus());
    }
  }, [openMenu]);

  const handleSelectProvince = (nextProvince: string) => {
    const nextCities = getCitiesForProvince(nextProvince);
    const keepCity = nextCities.find(
      (item) => normalizePersianText(item) === normalizePersianText(displayCity)
    );
    onChange({
      province: nextProvince,
      city: keepCity ?? '',
    });
    setProvinceQuery('');
    setCityQuery('');
    if (!keepCity && nextCities.length > 0) {
      setOpenMenu('city');
    } else {
      setOpenMenu(null);
    }
  };

  const handleClearProvince = (ev: ReactMouseEvent) => {
    ev.stopPropagation();
    onChange({ province: '', city: '' });
    setProvinceQuery('');
    setCityQuery('');
    setOpenMenu(null);
  };

  const handleSelectCity = (nextCity: string) => {
    onChange({
      province: displayProvince,
      city: nextCity,
    });
    setCityQuery('');
    setOpenMenu(null);
  };

  const handleClearCity = (ev: ReactMouseEvent) => {
    ev.stopPropagation();
    onChange({
      province: displayProvince,
      city: '',
    });
    setCityQuery('');
  };

  const cityDisabled = disabled || (!displayProvince && !displayCity);
  const trimmedCityQuery = cityQuery.trim();
  const canAddCustomCity =
    Boolean(displayProvince) &&
    trimmedCityQuery.length >= 2 &&
    !cityOptions.some(
      (item) =>
        normalizePersianText(item) === normalizePersianText(trimmedCityQuery)
    );

  return (
    <>
      {/* Province Field */}
      <div className="field" ref={provinceBoxRef}>
        <label htmlFor={provinceId}>{provinceLabel}</label>
        <div className="relative">
          <button
            id={provinceId}
            type="button"
            disabled={disabled}
            aria-haspopup="listbox"
            aria-expanded={openMenu === 'province'}
            onClick={() => {
              if (disabled) return;
              setProvinceQuery('');
              setOpenMenu((prev) => (prev === 'province' ? null : 'province'));
            }}
            className={`w-full min-h-[42px] flex items-center justify-between gap-2 rounded-[10px] border px-3 py-2 text-[0.9rem] transition-all text-right ${
              disabled
                ? 'cursor-not-allowed bg-slate-100 border-slate-200 text-slate-400'
                : openMenu === 'province'
                ? 'cursor-pointer bg-white border-emerald-500 ring-3 ring-emerald-500/15 text-slate-900'
                : 'cursor-pointer bg-white border-slate-300 hover:border-slate-400 text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0 flex-1">
              <MapPin
                className={`w-4 h-4 shrink-0 ${
                  displayProvince ? 'text-emerald-600' : 'text-slate-400'
                }`}
              />
              <span
                className={`truncate ${
                  displayProvince ? 'font-medium text-slate-900' : 'text-slate-400'
                }`}
              >
                {displayProvince || 'انتخاب استان...'}
              </span>
            </span>

            <span className="flex items-center gap-1 shrink-0">
              {displayProvince && !disabled && (
                <span
                  role="button"
                  tabIndex={-1}
                  title="پاک کردن استان"
                  onClick={handleClearProvince}
                  className="p-0.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </span>
              )}
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${
                  openMenu === 'province' ? 'rotate-180 text-emerald-600' : ''
                }`}
              />
            </span>
          </button>

          {openMenu === 'province' && (
            <div
              role="listbox"
              aria-label="فهرست استان‌های ایران"
              className="absolute right-0 left-0 mt-1.5 z-50 rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-md shadow-xl overflow-hidden"
            >
              <div className="p-2 border-b border-slate-100 bg-slate-50/70">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 pointer-events-none" />
                  <input
                    ref={provinceSearchRef}
                    type="text"
                    value={provinceQuery}
                    onChange={(ev) => setProvinceQuery(ev.target.value)}
                    placeholder="جستجوی استان..."
                    className="iran-location-search w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
                {filteredProvinces.length > 0 ? (
                  filteredProvinces.map((item) => {
                    const isSelected =
                      normalizePersianText(item) ===
                      normalizePersianText(displayProvince);
                    return (
                      <button
                        key={item}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => handleSelectProvince(item)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-right transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-500/12 text-emerald-800 font-semibold border border-emerald-500/25'
                            : 'text-slate-700 hover:bg-emerald-500/10 hover:text-emerald-900 border border-transparent'
                        }`}
                      >
                        <span className="truncate">{item}</span>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        )}
                      </button>
                    );
                  })
                ) : (
                  <p className="py-4 text-center text-xs text-slate-400">
                    استانی با این نام یافت نشد.
                  </p>
                )}
              </div>

              <div className="px-3 py-1.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-[11px] text-slate-500">
                <span>{toPersianDigits(filteredProvinces.length)} استان</span>
                {displayProvince && (
                  <button
                    type="button"
                    onClick={handleClearProvince}
                    className="text-rose-600 hover:text-rose-700 font-medium cursor-pointer"
                  >
                    حذف انتخاب
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* City Field */}
      <div className="field" ref={cityBoxRef}>
        <label htmlFor={cityId}>{cityLabel}</label>
        <div className="relative">
          <button
            id={cityId}
            type="button"
            disabled={cityDisabled}
            aria-haspopup="listbox"
            aria-expanded={openMenu === 'city'}
            onClick={() => {
              if (cityDisabled) return;
              setCityQuery('');
              setOpenMenu((prev) => (prev === 'city' ? null : 'city'));
            }}
            className={`w-full min-h-[42px] flex items-center justify-between gap-2 rounded-[10px] border px-3 py-2 text-[0.9rem] transition-all text-right ${
              cityDisabled
                ? 'cursor-not-allowed bg-slate-50 border-slate-200 text-slate-400'
                : openMenu === 'city'
                ? 'cursor-pointer bg-white border-emerald-500 ring-3 ring-emerald-500/15 text-slate-900'
                : 'cursor-pointer bg-white border-slate-300 hover:border-slate-400 text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0 flex-1">
              <Building2
                className={`w-4 h-4 shrink-0 ${
                  displayCity ? 'text-emerald-600' : 'text-slate-400'
                }`}
              />
              <span
                className={`truncate ${
                  displayCity ? 'font-medium text-slate-900' : 'text-slate-400'
                }`}
              >
                {displayCity ||
                  (displayProvince
                    ? 'انتخاب شهر...'
                    : 'ابتدا استان را انتخاب کنید')}
              </span>
            </span>

            <span className="flex items-center gap-1 shrink-0">
              {displayCity && !disabled && (
                <span
                  role="button"
                  tabIndex={-1}
                  title="پاک کردن شهر"
                  onClick={handleClearCity}
                  className="p-0.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </span>
              )}
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${
                  openMenu === 'city' ? 'rotate-180 text-emerald-600' : ''
                }`}
              />
            </span>
          </button>

          {openMenu === 'city' && (
            <div
              role="listbox"
              aria-label={
                displayProvince
                  ? `فهرست شهرهای استان ${displayProvince}`
                  : 'فهرست شهرها'
              }
              className="absolute right-0 left-0 mt-1.5 z-50 rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-md shadow-xl overflow-hidden"
            >
              <div className="p-2 border-b border-slate-100 bg-slate-50/70">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 pointer-events-none" />
                  <input
                    ref={citySearchRef}
                    type="text"
                    value={cityQuery}
                    onChange={(ev) => setCityQuery(ev.target.value)}
                    placeholder={`جستجوی شهر در ${displayProvince || 'ایران'}...`}
                    className="iran-location-search w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
                {filteredCities.length > 0 ? (
                  filteredCities.map((item) => {
                    const isSelected =
                      normalizePersianText(item) ===
                      normalizePersianText(displayCity);
                    return (
                      <button
                        key={item}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => handleSelectCity(item)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-right transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-500/12 text-emerald-800 font-semibold border border-emerald-500/25'
                            : 'text-slate-700 hover:bg-emerald-500/10 hover:text-emerald-900 border border-transparent'
                        }`}
                      >
                        <span className="truncate">{item}</span>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        )}
                      </button>
                    );
                  })
                ) : (
                  <p className="py-3 text-center text-xs text-slate-400">
                    شهری با این نام در فهرست یافت نشد.
                  </p>
                )}

                {canAddCustomCity && (
                  <button
                    type="button"
                    onClick={() => handleSelectCity(trimmedCityQuery)}
                    className="w-full flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs text-emerald-700 bg-emerald-50/70 hover:bg-emerald-100/80 border border-emerald-200/70 font-medium transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      انتخاب «{trimmedCityQuery}» به‌عنوان شهر
                    </span>
                  </button>
                )}
              </div>

              <div className="px-3 py-1.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  {toPersianDigits(filteredCities.length)} شهر
                  {displayProvince ? ` (${displayProvince})` : ''}
                </span>
                {displayCity && (
                  <button
                    type="button"
                    onClick={handleClearCity}
                    className="text-rose-600 hover:text-rose-700 font-medium cursor-pointer"
                  >
                    حذف شهر
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
