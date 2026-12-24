import axios, { Method } from 'axios'
import { createHmac } from 'crypto'

export interface IConfig {
  accessKey: string
  secretKey: string
  version: number
  mode: string
}

// The body to send: JSON, an already serialized JSON text as it is, or nothing. The API only takes
// JSON, so any other text is an error of the caller. The message does not quote it: it may be personal
const serialize = (data: any): string | undefined => {
  if (typeof data !== 'string') {
    return JSON.stringify(data)
  }
  if (data === '') {
    return undefined
  }
  try {
    JSON.parse(data)
  } catch {
    throw new TypeError('The body is a string that is not valid JSON: pass an object, or a JSON text')
  }
  return data
}

// Axios attaches the request to its errors, with the body and the Authorization header. They stay
// readable, but printing or serializing the error does not show them
const hideRequest = (error: any) => {
  for (const key of ['config', 'request', 'response']) {
    if (error[key]) {
      Object.defineProperty(error, key, { enumerable: false })
    }
  }
  Object.defineProperty(error, 'toJSON', {
    value: () => ({ name: error.name, message: error.message, code: error.code }),
  })
  return error
}

export class ApiMoney {
  accessKey: string
  secretKey: string
  version: number
  baseUrl: string

  constructor(config: IConfig) {
    this.accessKey = config.accessKey
    this.secretKey = config.secretKey
    this.version = config.version
    if (config.mode === 'prod') {
      this.baseUrl = 'https://emoney-services.w-ha.com/api/'
    } else {
      this.baseUrl = 'https://test-emoney-services.w-ha.com/api/'
    }
  }

  request(type: Method, endpoint: string, data?: any): Promise<any> {
    return new Promise((resolve, reject) => {
      const ts = Math.floor(Date.now())
      // The signature covers the exact body that is sent, and nothing when there is no body
      const body = serialize(data)
      const toSign = this.accessKey + ':' + ts + ':' + this.version + ':' + (body ?? '')
      const hash = createHmac('sha256', this.secretKey).update(toSign).digest('hex')
      axios
        .request({
          method: type,
          url: this.baseUrl + endpoint.replace(/^\/+/, ''),
          data: body,
          transformRequest: (payload) => payload,
          headers: {
            Authorization: `AUTH ${this.accessKey}:${ts}:${this.version}:${hash}`,
            'Content-type': 'application/json',
          },
        })
        .then((response) => resolve(response.data))
        // Without a response, as when the network fails, the error itself is all there is. A response
        // cut before its end has no body either
        .catch((err) => reject(err.response?.data !== undefined ? err.response.data : hideRequest(err)))
    })
  }
}
