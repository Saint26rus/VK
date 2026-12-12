# Манифесты коллекции Tapli

Актуально на 12 декабря 2026 года. Все 44 IPA имеют прочитанные метаданные; для каждого создан отдельный src/server/manifests/<appId>.plist.template и запись index.json. Старое состояние «22 прочитано / 22 ожидают» завершено.

Шаблоны не являются публичными установочными ссылками. Сервер создаёт XML с временным package ticket только после проверки доступа к точной сборке. Приватные IPA, адреса Drive и действующие билеты в GitHub не размещаются. Закрытая установка владельца уже настроена для всех 44 и ранее им подтверждена; это не автоматическое включение покупательского доступа или криптографическая проверка подписи.

| Приложение          | Bundle ID из IPA                    | CFBundleVersion |
| ------------------- | ----------------------------------- | --------------- |
| snapchat            | com.toyopagroup.picaboo             | 14.35.0.56      |
| rutube              | ru.rutube.main                      | 46.6.8          |
| roblox              | com.roblox.robloxmobile             | 2.749.1425      |
| premier-zoo         | com.pecta.zoodelivery               | 5               |
| premier             | ru.gpmrtv.svod                      | 311902          |
| ps-remote-play      | com.playstation.psremoteplay        | 1753            |
| ps-app              | com.playstation.eu.playstationadhoc | 26110200        |
| okko                | ru.more.yotaplay                    | 66880           |
| mx-player           | com.dev.mxvideoplayer               | 1               |
| kimi                | com.moonshot.kimichat               | 381030          |
| instagram           | com.burbn.instagram                 | 1129899303      |
| hoff                | ru.hoff.app                         | 46              |
| happ-plus           | su.ffg.happ.plus                    | 2606221809      |
| happ                | su.ffg.happ                         | 2611270926      |
| grok                | ai.x.GrokApp                        | 5115            |
| fixprice            | ru.fix-price.ios-app                | 1               |
| firefox             | org.mozilla.ios.Firefox             | 81395           |
| fasten              | ru.yandex.uber                      | 507025          |
| facebook            | com.facebook.Facebook               | 1128161262      |
| epic-games          | com.epicgames.ega                   | 4244            |
| dropbox             | com.getdropbox.Dropbox              | 501.2.2         |
| discord             | com.hammerandchisel.discord         | 125033          |
| deepseek            | com.deepseek.chat                   | 3               |
| claude              | com.anthropic.claude                | 47469503860     |
| capcut              | com.lemon.lvoverseas                | 20.4.0.95       |
| auto-ru             | ru.AutoRu                           | 110479          |
| aliexpress          | ru.aliexpress.buyer                 | 8.93.2.3714610  |
| 2gis                | ru.doublegis.grymmobile             | 7.32.0.15       |
| mail-ru             | ru.mail.mail                        | 90407           |
| sber-finance-online | com.digit.budg                      | 1               |
| sber-assets-online  | com.assetsonline.ios                | 3               |
| tiktok              | com.zhiliaoapp.musically            | 481032          |
| max                 | ru.oneme.app                        | 31710           |
| yandex-pay          | com.yandex.fintech.bank-app         | 33840           |
| vk-video            | com.vk.vkvideo.prod                 | 2124            |
| vk-music            | com.music.vk                        | 1106            |
| vk-vkusnyashka      | com.hvosty.app                      | 29              |
| vk-original         | com.vk.vkclient                     | 8165            |
| avito-ios           | ru.avito.app                        | 1747751986      |
| whatsapp-business   | net.whatsapp.WhatsAppSMB            | 1129603536      |
| whatsapp            | net.whatsapp.WhatsApp               | 1129600208      |
| wechat              | com.tencent.xin                     | 8.0.81.35       |
| viber               | com.viber                           | 29.8.0.1        |
| v2raytun            | com.databridges.privacy.v2RayTun    | 6               |

## Особенности названий

- premier-zoo: фактическое приложение ZooDelivery, com.pecta.zoodelivery.
- epic-games: фактическое приложение Authenticator, com.epicgames.ega. Игровая библиотека не обещается.
- yandex-pay: внутри IPA указан Яндекс Банк. Подробности и минимальная iOS отображены в карточках по прочитанным метаданным.

Эти различия сохранены, а оригинальные значки вариантов извлечены из соответствующих IPA.

## Проверка

```sh
npm run manifests:generate
npm run manifests:check
```

Генератор использует обезличенный src/server/catalog-builds.json и каталог. Режим --check ничего не меняет и выполняется в CI. На каждое приложение предусмотрена страница /install/<appId> с двумя действиями: подготовить установку → установить. Истечение билета не продлевает права на сборку. Неперсональная подпись не обеспечивает непередаваемость уже полученного IPA.

Покупательские artifacts, бесплатная проба и платёжный заказ подключаются отдельно; их незавершённое состояние описано в [чек-листе запуска](launch-checklist.md). Наличие шаблона или карточки не выдаёт покупательское право.
