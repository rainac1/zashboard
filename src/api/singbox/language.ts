import { LANG } from '@/constant'
import { language } from '@/store/settings'

export const getSingboxLanguage = (): string => {
  switch (language.value) {
    case LANG.ZH_CN:
      return 'zh-Hans'
    case LANG.ZH_TW:
      return 'zh-Hant'
    case LANG.RU_RU:
      return 'ru'
    default:
      return 'en'
  }
}
