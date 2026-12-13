import type Page from "../Page.js";

const header = (target, name, queryName = name, vc?: (v) => any): any => {
    queryName = (queryName as string).toLowerCase();
    const defaultValue = Symbol.for(`header-${name}`);
    Object.defineProperty(target, name, {
        get(this: Page) {
            let value = this.request.headers[queryName];
            if (value !== void 0) {
                if (vc) {
                    value = vc(value);
                }
            } else {
                value = this[defaultValue];
            }
            Object.defineProperty(this, name, {
                value, configurable: true, enumerable: true
            });
            return value;
        },
        set(v) {
            this[defaultValue] = v;
        },
    })
}


export const Header = (page, name?) => {

    if (name === void 0) {
        return (p, n) => header(p, n, page);
    }

    return header(page, name, name);
};
