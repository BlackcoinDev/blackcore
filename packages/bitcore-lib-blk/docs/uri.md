# Blackcoin URIs

Represents a Blackcoin payment URI (`blackcoin:`). URI strings are the standard way to share payment requests, as links or QR codes.

URI Examples:

```sh
blackcoin:BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg
blackcoin:BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg?amount=1.2
blackcoin:BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg?amount=1.2&message=Payment&label=Blackcoin&extra=other-param
```

## URI Validation

The main use that we expect you'll have for the `URI` class in bitcore-lib-blk is validating and parsing Blackcoin URIs. A `URI` instance exposes the address as a bitcore `Address` object and the amount in Satoshis, if present.

The code for validating URIs looks like this:

```javascript
var uriString = 'blackcoin:BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg?amount=1.2';
var valid = URI.isValid(uriString);
var uri = new URI(uriString);
console.log(uri.address.network, uri.amount); // 'livenet', 120000000
```

## URI Parameters

All standard parameters can be found as members of the `URI` instance. However a Blackcoin URI may contain other non-standard parameters, all those can be found under the `extra` namespace.

See [the official BIP21 spec](https://github.com/bitcoin/bips/blob/master/bip-0021.mediawiki) for more information.

## Create URI

Another important use case for the `URI` class is creating a Blackcoin URI for sharing a payment request. That can be accomplished by using a dictionary to create an instance of URI.

The code for creating an URI from an Object looks like this:

```javascript
var uriString = new URI({
  address: '12A1MyfXbW6RhdRAZEqofac5jCQQjwEPBu',
  amount : 10000, // in satoshis
  message: 'My payment request'
});
var uriString = uri.toString();
```
