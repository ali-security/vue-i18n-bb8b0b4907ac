import { getOwn, isObjectPrototypeKey, merge } from '../../src/util'

const builtins = [Object.prototype, Object, Object.prototype.toString]
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key)
const assertNotPolluted = () => {
  builtins.forEach(target => {
    assert.strictEqual(hasOwn(target, 'polluted'), false)
  })
}
const ignoreWarning = locale =>
  `[vue-i18n] Ignore '${locale}' locale: it is a property name of Object.prototype`

describe('locales named after Object.prototype properties', () => {
  const locales = ['__proto__', 'constructor', 'toString']
  let spy

  beforeEach(() => {
    spy = sinon.spy(console, 'warn')
  })

  afterEach(() => {
    spy.restore()
    builtins.forEach(target => {
      delete target.polluted
    })
  })

  describe('util', () => {
    it('getOwn', () => {
      const obj = { en: { hello: 'hello' } }
      assert.strictEqual(getOwn(obj, 'en'), obj.en)
      assert.strictEqual(getOwn(obj, 'ja'), undefined)
      locales.forEach(key => {
        assert.strictEqual(getOwn(obj, key), undefined)
      })
      // `__proto__` can be an own key, e.g. from `JSON.parse`
      assert.deepStrictEqual(
        getOwn(JSON.parse('{"__proto__": {"hello": "hello"}}'), '__proto__'),
        { hello: 'hello' }
      )
    })

    it('isObjectPrototypeKey', () => {
      ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty'].forEach(key => {
        assert.strictEqual(isObjectPrototypeKey(key), true)
      })
      ;['en', 'ja-JP', 'prototype', ''].forEach(key => {
        assert.strictEqual(isObjectPrototypeKey(key), false)
      })
    })

    it('merge does not copy into Object.prototype', () => {
      assert.throws(() => merge(Object.prototype, { polluted: 'yes' }), /Invalid value/)
      assert.strictEqual({}.polluted, undefined)
    })

    it('merge does not write into built-in objects', () => {
      // e.g. resources parsed from untrusted JSON, where `__proto__` is an own key
      const ret = merge({}, JSON.parse(
        '{"__proto__": {"polluted": "yes"}, "constructor": {"polluted": "yes"}, "toString": {"polluted": "yes"}, "en": {"__proto__": {"polluted": "yes"}, "hello": "hello"}}'
      ))

      assertNotPolluted()
      assert.strictEqual(Object.getPrototypeOf(ret), Object.prototype)
      assert.strictEqual(Object.getPrototypeOf(ret.en), Object.prototype)
      assert.deepStrictEqual(Object.keys(ret.en), ['hello'])
    })
  })

  describe('VueI18n', () => {
    const cases = [
      ['setLocaleMessage', 'messages', 'message'],
      ['mergeLocaleMessage', 'messages', 'message'],
      ['setDateTimeFormat', 'dateTimeFormats', { year: 'numeric' }],
      ['mergeDateTimeFormat', 'dateTimeFormats', { year: 'numeric' }],
      ['setNumberFormat', 'numberFormats', { style: 'decimal' }],
      ['mergeNumberFormat', 'numberFormats', { style: 'decimal' }]
    ]

    cases.forEach(([method, option, value]) => {
      describe(method, () => {
        locales.forEach(locale => {
          it(`ignores ${locale}`, () => {
            const options = {
              locale: 'en',
              messages: { en: { hello: 'hello' } },
              dateTimeFormats: { en: { short: { year: 'numeric' } } },
              numberFormats: { en: { decimal: { style: 'decimal' } } }
            }
            const i18n = new VueI18n(options)
            i18n[method](locale, { polluted: value })

            // nothing is written into built-in objects
            assertNotPolluted()
            // the objects the application passed in keep their prototype and get no entry
            ;['messages', 'dateTimeFormats', 'numberFormats'].forEach(name => {
              assert.strictEqual(Object.getPrototypeOf(options[name]), Object.prototype)
              assert.deepStrictEqual(Object.keys(options[name]), ['en'])
            })
            assert.deepStrictEqual(Object.keys(i18n[option]), ['en'])
            assert(spy.calledWith(ignoreWarning(locale)))
          })
        })

        it('does not write a `__proto__` key into built-in objects', () => {
          const i18n = new VueI18n({
            locale: 'en',
            messages: { en: { hello: 'hello' } },
            dateTimeFormats: { en: { short: { year: 'numeric' } } },
            numberFormats: { en: { decimal: { style: 'decimal' } } }
          })
          // e.g. a resource parsed from untrusted JSON, where `__proto__` is an own key
          i18n[method]('en', JSON.parse(
            `{"__proto__": {"polluted": ${JSON.stringify(value)}}}`
          ))

          assertNotPolluted()
        })
      })
    })

    locales.forEach(locale => {
      it(`getters return an empty object for ${locale}`, () => {
        const i18n = new VueI18n({
          locale: 'en',
          messages: { en: { hello: 'hello' } }
        })
        ;[
          i18n.getLocaleMessage(locale),
          i18n.getDateTimeFormat(locale),
          i18n.getNumberFormat(locale)
        ].forEach(got => {
          assert.strictEqual(Object.getPrototypeOf(got), Object.prototype)
          assert.deepStrictEqual(Object.keys(got), [])
        })
      })
    })

    it('t / te / d / n do not resolve built-ins', () => {
      const i18n = new VueI18n({
        locale: 'ja',
        fallbackLocale: ['__proto__'],
        silentTranslationWarn: true,
        silentFallbackWarn: true,
        messages: { en: { hello: 'hello' } },
        dateTimeFormats: { en: { short: { year: 'numeric' } } },
        numberFormats: { en: { decimal: { style: 'decimal' } } }
      })
      assert.strictEqual(i18n.t('toString'), 'toString')
      assert.strictEqual(i18n.te('toString', '__proto__'), false)
      assert.strictEqual(i18n.d(new Date(), 'toString'), '')
      assert.strictEqual(i18n.n(1, 'toString'), '')
    })

    it('does not inject messages into another instance that shares the messages', () => {
      const messages = { en: { hello: 'hello' } }
      const options = {
        locale: 'ja',
        fallbackLocale: 'en',
        silentTranslationWarn: true,
        silentFallbackWarn: true,
        messages
      }
      const a = new VueI18n(options)
      a.setLocaleMessage('__proto__', { ja: { hello: 'injected' } })
      const b = new VueI18n(options)

      assert.strictEqual(a.t('hello'), 'hello')
      assert.strictEqual(b.t('hello'), 'hello')
    })

    it('merging resources locale by locale ignores them', () => {
      const i18n = new VueI18n({ locale: 'en', messages: { en: {} } })
      // e.g. resources parsed from untrusted JSON, where `__proto__` is an own key
      const messages = JSON.parse('{"__proto__": {"polluted": "yes"}, "ja": {"hello": "こんにちは"}}')
      const dateTimeFormats = JSON.parse('{"constructor": {"polluted": {"year": "numeric"}}}')
      const numberFormats = JSON.parse('{"toString": {"polluted": {"style": "decimal"}}}')
      Object.keys(messages).forEach(locale => {
        i18n.mergeLocaleMessage(locale, messages[locale])
      })
      Object.keys(dateTimeFormats).forEach(locale => {
        i18n.mergeDateTimeFormat(locale, dateTimeFormats[locale])
      })
      Object.keys(numberFormats).forEach(locale => {
        i18n.mergeNumberFormat(locale, numberFormats[locale])
      })

      assertNotPolluted()
      assert.deepStrictEqual(i18n.getLocaleMessage('ja'), { hello: 'こんにちは' })
    })
  })

  describe('component options', () => {
    // e.g. resources parsed from untrusted JSON, where `__proto__` is an own key
    const resource = '{"__proto__": {"polluted": "yes"}, "constructor": {"polluted": "yes"}, "ja": {"hello": "こんにちは"}}'

    it('sharedMessages ignores them', () => {
      const messages = { en: { hello: 'hello' } }
      const vm = new Vue({
        i18n: {
          locale: 'en',
          messages,
          sharedMessages: JSON.parse(resource)
        }
      })

      assertNotPolluted()
      assert.strictEqual(Object.getPrototypeOf(messages), Object.prototype)
      assert.deepStrictEqual(Object.keys(messages), ['en', 'ja'])
      assert.strictEqual(vm.$t('hello', 'ja'), 'こんにちは')
      assert(spy.calledWith(ignoreWarning('__proto__')))
      assert(spy.calledWith(ignoreWarning('constructor')))
    })

    it('custom blocks ignore them', () => {
      const messages = { en: { hello: 'hello' } }
      const vm = new Vue({
        i18n: { locale: 'en', messages },
        __i18n: [resource]
      })

      assertNotPolluted()
      assert.strictEqual(Object.getPrototypeOf(messages), Object.prototype)
      assert.deepStrictEqual(Object.keys(messages), ['en', 'ja'])
      assert.strictEqual(vm.$t('hello', 'ja'), 'こんにちは')
      assert(spy.calledWith(ignoreWarning('__proto__')))
      assert(spy.calledWith(ignoreWarning('constructor')))
    })

    it('custom blocks merged into a VueI18n instance ignore them', () => {
      const i18n = new VueI18n({
        locale: 'en',
        messages: { en: { hello: 'hello' } }
      })
      const vm = new Vue({
        i18n,
        __i18n: [resource]
      })

      assertNotPolluted()
      assert.deepStrictEqual(Object.keys(i18n.messages), ['en', 'ja'])
      assert.strictEqual(vm.$t('hello', 'ja'), 'こんにちは')
      assert(spy.calledWith(ignoreWarning('__proto__')))
      assert(spy.calledWith(ignoreWarning('constructor')))
    })
  })
})
