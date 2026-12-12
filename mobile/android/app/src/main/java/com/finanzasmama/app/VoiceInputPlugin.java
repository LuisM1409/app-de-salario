package com.finanzasmama.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.speech.RecognizerIntent;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;

@CapacitorPlugin(name = "VoiceInput")
public class VoiceInputPlugin extends Plugin {

    @PluginMethod
    public void listen(PluginCall call) {
        String language = call.getString("language", "es-VE");
        String prompt = call.getString("prompt", "Di tu gasto o ingreso");

        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "es");
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt);

        try {
            startActivityForResult(call, intent, "handleSpeechResult");
        } catch (ActivityNotFoundException ex) {
            call.reject("Este teléfono no tiene dictado por voz instalado. Puedes escribir tu gasto arriba.");
        }
    }

    @ActivityCallback
    private void handleSpeechResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("No se escuchó texto. Toca el micrófono e intenta de nuevo.");
            return;
        }

        ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        if (matches == null || matches.isEmpty() || matches.get(0) == null || matches.get(0).trim().isEmpty()) {
            call.reject("No se entendió el audio. Intenta hablar más cerca o escríbelo.");
            return;
        }

        JSObject response = new JSObject();
        response.put("text", matches.get(0).trim());
        call.resolve(response);
    }
}
