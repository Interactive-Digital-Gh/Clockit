// Functions missing from Safari before 15.4/16 that the app, Next.js or its
// libraries call. The build target (package.json "browserslist") only
// rewrites syntax; these fill in the missing built-ins. Each is a no-op where
// the browser already has it.
import "core-js/actual/array/at"
import "core-js/actual/array/find-last"
import "core-js/actual/array/find-last-index"
import "core-js/actual/array/to-reversed"
import "core-js/actual/array/to-sorted"
import "core-js/actual/array/to-spliced"
import "core-js/actual/array/with"
import "core-js/actual/object/has-own"
import "core-js/actual/string/at"
import "core-js/actual/structured-clone"
import "core-js/actual/typed-array/at"
