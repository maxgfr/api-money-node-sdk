# api-money-node-sdk

Un-official node sdk for [api-money.com](https://www.api-money.com/docs)

## Install

```sh
$ npm install api-money-node-sdk
```

## Usage

```ts
const { ApiMoney } = require('api-money-node-sdk')

const client = new ApiMoney({
  secretKey: 'your_secret_key',
  accessKey: 'your_access_key',
  mode: 'dev', // or 'prod'
  version: 1,
})

client
  .request('POST', '/accounts/standard', {
    subscriber: {
      lastname: 'Gfr',
      firstname: 'Max',
      birthdate: '1998-01-01',
      birth_country: 'FRA',
      birth_city: 'Paris',
      nationality: 'FRA',
      citizen_us: false,
      fiscal_us: false,
      fiscal_out_france: false,
    },
    address: {
      label1: 'Place de la Concorde',
      zip_code: '75008',
      city: 'Paris',
      country: 'FRA',
    },
    email: 'max@test.com',
  })
  .then((account) => {
    // `account` is the body of the response
    console.log('Account created')
  })
  .catch((error) => {
    // Log the code only: the rest can repeat the personal data that was sent
    console.error('Account not created:', error.code)
  })

// The body is optional
client.request('GET', '/accounts').then((accounts) => {
  // ...
})
```

The promise resolves with the body of the response. It rejects with the body of the
error response, or with the error itself when no response came, as when the network fails.

Both bodies can hold personal data: do not log them whole. The error of a failed connection
does not print the request, but `error.config` still gives its body and its `Authorization`
header.

The body of a request is an object, or a string that is already JSON, which is sent as it is.
Any other string rejects with a `TypeError` and nothing is sent. An empty string means no body.
