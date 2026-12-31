/* eslint-disable no-redeclare, default-param-last */

import * as https from "https";

import makeRequest, { RequestOptions } from "./http";

import {
  buildPath,
  Parameters,
  HeaderOptions,
  validateParams,
  validateHeaders,
  buildBodyParams,
  buildQueryParams,
} from "./helpers";

import { SubResource } from "./base";

interface APIEndpointDefinition<Opts, Return> {
  method: "get" | "put" | "post" | "patch" | "delete";

  path: string;

  defaults?: {
    host?: string;
    port?: string;
    headers?: any;
    basePath?: string;
  };

  bodyParams?: Parameters;
  queryParams?: Parameters;
  headerOptions?: HeaderOptions;

  potentialErrors?: any;

  beforeRequest?: (opts: Opts) => Partial<Opts> | Array<any>;
  afterRequest?: (err: any | null, opts: Return) => Return;
}

function APIEndpoint<Opts, Return>(def: APIEndpointDefinition<Opts, Return>) {
  function call(cb: { (err: any, res: Return): any }): void;

  function call(): Promise<Return>;

  function call(opts: Opts, cb: { (err: any, res: Return): any }): void;

  function call(opts: Opts): Promise<Return>;

  function call(opts: Opts, overrides?: RequestOptions): Promise<Return>;

  function call(
    opts: Opts,
    overrides: RequestOptions,
    cb: {
      (err: any, res: Return): any;
    }
  ): void;

  async function call<
    RequestOverrides extends https.RequestOptions & { body?: any, skipPreRequest?: boolean } = https.RequestOptions
  >(
    this: SubResource,
    input: Opts | { (err: any, res: Return): any } = {} as any,
    overrides?: RequestOverrides | { (err: any, res: Return): any },
    cb?: { (err: any, res: Return): any }
  ): Promise<Return | any | null> {
    // The request builders remove consumed keys. Keep those changes local to this call.
    const opts = typeof input === "function" ? input : { ...input };
    const params = { ...def.bodyParams, ...def.queryParams };

    validateParams(params, opts);

    const path = buildPath(`${this.basePath}${def.path}`, opts);

    const query = def.queryParams && buildQueryParams(def.queryParams, opts);

    const optz = def.bodyParams ? buildBodyParams(def.bodyParams, opts) : opts;

    const body =
      def.beforeRequest?.(optz as Opts) ??
      (Object.keys(optz).length ? optz : null);

    // strip off protocol from host override if needed
    const override =
      overrides && typeof overrides !== "function" && overrides.host
        ? { ...overrides, host: overrides.host.replace(/^https?:\/\//, "") }
        : overrides;

    const skipPre = !!(
      overrides &&
      typeof overrides !== "function" &&
      (overrides as any).skipPreRequest
    );

    if (override && typeof override !== "function" && override.skipPreRequest) {
      delete override.skipPreRequest;
    }

    const request = {
      headers: {},
      method: def.method,
      path: query ? `${path}?${query}` : path,
      ...(this.config.user &&
        this.config.pass && {
          auth: `${this.config.user}:${this.config.pass}`,
        }),
      ...(this.config.__bearer && {
        headers: { Authorization: `Bearer ${this.config.__bearer}` },
      }),
      ...def.defaults,
      ...(body && { body }),
      ...(this.config.host && {
        host: this.config.host.replace(/^https?:\/\//, ""),
      }),
      ...(typeof override !== "function" && override),
    };

    if (!skipPre) {
      await this.preRequest?.();
    }
    
    const builtRequest = this.buildRequest?.(request, def, opts);

    validateHeaders(
      builtRequest?.headers ?? request.headers,
      def.headerOptions
    );

    let error: any = null;
    let response: Return | undefined;

    try {
      [error, response] = await makeRequest<Return>(
        builtRequest ?? request,
        {
          maxNetworkRetries: (this.config as any).maxNetworkRetries!,
          timeout: (this.config as any).timeout!,
        }
      );
    } catch (err: any) {
      const rejection = Array.isArray(err) ? err[0] : err;

      if (!skipPre && this.postRequest && await this.postRequest(rejection)) {
        // postRequest handled the error (e.g. token refresh) — retry once
        this.buildRequest?.(request, def, opts);
        [error, response] = await makeRequest<Return>(request, {
          maxNetworkRetries: 0,
          timeout: (this.config as any).timeout!,
        });
      } else {
        throw err;
      }
    }

    const finalResponse =
      def.afterRequest?.(error, response ?? ({} as Return)) ?? response;

    if (typeof opts === "function") {
      return (opts as any)(error, finalResponse);
    }

    if (overrides && typeof overrides === "function") {
      return (overrides as any)(error, finalResponse);
    }

    if (cb && typeof cb === "function") {
      return (cb as any)(error, finalResponse);
    }

    if (error) {
      throw error;
    }

    return finalResponse;
  }

  return call;
}

export default APIEndpoint;
export { APIEndpoint, APIEndpointDefinition };
