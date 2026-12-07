import AuthenticationServices
import Capacitor
import CryptoKit
import Foundation
import UIKit

/// Native sign-in for the iPhone app. JavaScript name: FitAuth.
///
/// The web view cannot run Firebase's Google / Apple pop-ups, so the system does the sign-in and hands back an
/// ID token. JavaScript then signs in to Firebase with that token (signInWithCredential).
/// No Google or Firebase SDK is needed:
///   • Apple:  AuthenticationServices (Sign in with Apple sheet). The nonce is made here; Firebase gets the raw
///             nonce, Apple only ever sees its SHA-256.
///   • Google: ASWebAuthenticationSession with OAuth 2.0 + PKCE for the iOS client of the Firebase project
///             (redirect to the reversed client ID scheme, which is in Info.plist). No client secret exists or is used.
/// Nothing here stores tokens: they go straight to JavaScript and from there to Firebase.
@objc(FitAuthPlugin)
public class FitAuthPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "FitAuthPlugin"
    public let jsName = "FitAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "apple", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "google", returnType: CAPPluginReturnPromise),
    ]

    private var appleCall: CAPPluginCall?
    private var appleNonce: String?
    private var webSession: ASWebAuthenticationSession?

    // MARK: helpers

    private static func randomString(_ bytes: Int = 32) -> String? {
        var data = [UInt8](repeating: 0, count: bytes)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes, &data) == errSecSuccess else { return nil }
        return Data(data).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    private static func sha256(_ s: String) -> Data { Data(SHA256.hash(data: Data(s.utf8))) }
    private static func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }
    private static func base64url(_ d: Data) -> String {
        d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    private var window: UIWindow {
        bridge?.viewController?.view.window
            ?? UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
            ?? UIWindow()
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { window }
    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { window }

    // MARK: Sign in with Apple

    @objc func apple(_ call: CAPPluginCall) {
        guard let nonce = FitAuthPlugin.randomString() else { call.reject("Could not start sign-in", "unknown"); return }
        DispatchQueue.main.async {
            if let old = self.appleCall { old.reject("Sign-in was cancelled.", "user-cancelled") }
            self.appleCall = call
            self.appleNonce = nonce
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName, .email]
            request.nonce = FitAuthPlugin.hex(FitAuthPlugin.sha256(nonce))
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = appleCall else { return }
        appleCall = nil
        defer { appleNonce = nil }
        guard let cred = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = cred.identityToken, let token = String(data: tokenData, encoding: .utf8),
              let nonce = appleNonce else {
            call.reject("Something went wrong. Please try again.", "unknown"); return
        }
        // Apple shares the name only the first time someone signs in to this app.
        let name = [cred.fullName?.givenName, cred.fullName?.familyName].compactMap { $0 }.joined(separator: " ")
        // the one-time authorization code lets Firebase revoke Apple's token when the account is deleted
        let code = cred.authorizationCode.flatMap { String(data: $0, encoding: .utf8) } ?? ""
        call.resolve(["idToken": token, "rawNonce": nonce, "name": name, "authorizationCode": code])
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = appleCall else { return }
        appleCall = nil
        appleNonce = nil
        let code = (error as? ASAuthorizationError)?.code
        if code == .canceled { call.reject("Sign-in was cancelled.", "user-cancelled") }
        else { call.reject("Sign in with Apple didn't work. Please try again.", "unknown") }
    }

    // MARK: Google (OAuth 2.0 + PKCE in the system browser sheet)

    @objc func google(_ call: CAPPluginCall) {
        // clientId: the iOS OAuth client of the Firebase project, e.g. 123-abc.apps.googleusercontent.com
        guard let clientId = call.getString("clientId"), clientId.hasSuffix(".apps.googleusercontent.com") else {
            call.reject("This sign-in method isn't available here.", "operation-not-allowed"); return
        }
        let scheme = "com.googleusercontent.apps." + clientId.replacingOccurrences(of: ".apps.googleusercontent.com", with: "")
        let redirect = scheme + ":/oauthredirect"
        // PKCE (code_verifier) and state tie the answer to this request; no client secret is involved
        guard let verifier = FitAuthPlugin.randomString(48), let state = FitAuthPlugin.randomString(16)
        else { call.reject("Could not start sign-in", "unknown"); return }
        let challenge = FitAuthPlugin.base64url(FitAuthPlugin.sha256(verifier))

        var c = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        c.queryItems = [
            URLQueryItem(name: "client_id", value: clientId),
            URLQueryItem(name: "redirect_uri", value: redirect),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: "openid email profile"),
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "state", value: state),
            URLQueryItem(name: "prompt", value: "select_account"),
        ]
        guard let url = c.url else { call.reject("Could not start sign-in", "unknown"); return }

        DispatchQueue.main.async {
            // one sign-in window at a time (a second tap must not orphan the first one's answer)
            if self.webSession != nil { call.reject("Sign-in is already open.", "cancelled-popup-request"); return }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] callback, error in
                self?.webSession = nil
                if let err = error as? ASWebAuthenticationSessionError, err.code == .canceledLogin {
                    call.reject("Sign-in was cancelled.", "user-cancelled"); return
                }
                guard error == nil, let callback = callback,
                      let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems,
                      items.first(where: { $0.name == "state" })?.value == state,
                      let code = items.first(where: { $0.name == "code" })?.value else {
                    call.reject("Google sign-in didn't work. Please try again.", "unknown"); return
                }
                FitAuthPlugin.exchange(code: code, verifier: verifier, clientId: clientId, redirect: redirect) { token in
                    if let token = token { call.resolve(["idToken": token]) }
                    else { call.reject("Google sign-in didn't work. Please try again.", "unknown") }
                }
            }
            session.presentationContextProvider = self
            // a fresh, private sheet: no cookies shared with Safari, so the account picker always shows
            session.prefersEphemeralWebBrowserSession = true
            self.webSession = session
            if !session.start() { self.webSession = nil; call.reject("Could not open the sign-in window.", "unknown") }
        }
    }

    private static func exchange(code: String, verifier: String, clientId: String, redirect: String, done: @escaping (String?) -> Void) {
        var req = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        req.httpMethod = "POST"
        req.timeoutInterval = 30
        req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        var form = URLComponents()
        form.queryItems = [
            URLQueryItem(name: "code", value: code),
            URLQueryItem(name: "client_id", value: clientId),
            URLQueryItem(name: "code_verifier", value: verifier),
            URLQueryItem(name: "redirect_uri", value: redirect),
            URLQueryItem(name: "grant_type", value: "authorization_code"),
        ]
        // URLComponents leaves "+" unescaped; in a form body that would read as a space
        req.httpBody = form.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B").data(using: .utf8)
        URLSession.shared.dataTask(with: req) { data, response, _ in
            guard (response as? HTTPURLResponse)?.statusCode == 200, let data = data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let token = json["id_token"] as? String else { done(nil); return }
            done(token)
        }.resume()
    }
}
