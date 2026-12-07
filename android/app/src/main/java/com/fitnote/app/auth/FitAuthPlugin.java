package com.fitnote.app.auth;

import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import org.json.JSONObject;

/**
 * JavaScript bridge: window.Capacitor.Plugins.FitAuth.
 * Google sign-in with Android's own account picker (Credential Manager). It returns a Google ID token for the
 * Firebase project's web client; JavaScript signs in to Firebase with it (signInWithCredential). No token is stored.
 * Sign in with Apple is not offered on Android (the app keeps email + password and Google there).
 */
@CapacitorPlugin(name = "FitAuth")
public class FitAuthPlugin extends Plugin {

    /** The "nonce" claim of an ID token (its signature is checked by Firebase when signing in). */
    private static String nonceOf(String idToken) {
        try {
            String[] parts = idToken.split("\\.");
            if (parts.length < 2) return null;
            byte[] json = Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            return new JSONObject(new String(json, StandardCharsets.UTF_8)).optString("nonce", null);
        } catch (Exception e) {
            return null;
        }
    }

    @PluginMethod
    public void google(PluginCall call) {
        // serverClientId: the Firebase project's WEB OAuth client (…apps.googleusercontent.com)
        String clientId = call.getString("serverClientId");
        if (clientId == null || !clientId.endsWith(".apps.googleusercontent.com")) {
            call.reject("This sign-in method isn't available here.", "operation-not-allowed");
            return;
        }
        byte[] n = new byte[16];
        new SecureRandom().nextBytes(n);
        StringBuilder nonce = new StringBuilder();
        for (byte b : n) nonce.append(String.format("%02x", b));

        final String expected = nonce.toString();
        GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce.toString()).build();
        GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
        CredentialManager manager = CredentialManager.create(getContext());
        manager.getCredentialAsync(
            getActivity(), request, new CancellationSignal(), ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential c = response.getCredential();
                    if (c instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                        try {
                            GoogleIdTokenCredential g = GoogleIdTokenCredential.createFrom(((CustomCredential) c).getData());
                            // the token must answer THIS request: its nonce is the one we just made
                            if (!expected.equals(nonceOf(g.getIdToken()))) {
                                call.reject("Google sign-in didn't work. Please try again.", "unknown");
                                return;
                            }
                            JSObject out = new JSObject();
                            out.put("idToken", g.getIdToken());
                            call.resolve(out);
                            return;
                        } catch (Exception ignored) {
                            // fall through
                        }
                    }
                    call.reject("Google sign-in didn't work. Please try again.", "unknown");
                }

                @Override
                public void onError(GetCredentialException e) {
                    if (e instanceof GetCredentialCancellationException) call.reject("Sign-in was cancelled.", "user-cancelled");
                    else if (e instanceof NoCredentialException) call.reject("Add a Google account to this phone first, then try again.", "no-account");
                    else call.reject("Google sign-in didn't work. Please try again.", "unknown");
                }
            }
        );
    }
}
