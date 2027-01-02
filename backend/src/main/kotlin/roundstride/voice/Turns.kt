package roundstride.voice

internal class Turns {
    private var speaking = false
    private var playing = false
    private var replying = false
    private var introduced = false
    private var discussed = false
    private var pending = false
    private var checked = false

    fun event(kind: String) {
        when (kind) {
            "input_audio_buffer.speech_started" -> {
                speaking = true
                pending = false
                checked = false
            }
            "input_audio_buffer.speech_stopped" -> speaking = false
            "input_audio_buffer.committed" -> {
                pending = true
                speaking = false
            }
            "response.created" -> replying = true
            "response.done" -> replying = false
            "output_audio_buffer.started" -> playing = true
            "output_audio_buffer.stopped",
            "output_audio_buffer.cleared" -> playing = false
        }
    }

    fun cue(warning: Boolean, discussion: Boolean, idle: Boolean): String? {
        if (speaking || playing || replying) return null
        val instruction =
            when {
                warning -> "Mention five minutes remain. Invite testing and wrap-up."
                discussion && !discussed -> {
                    discussed = true
                    "Ask the oral follow-up. The source is frozen."
                }
                pending ->
                    "Respond to the last turn. Let the candidate think aloud. Wrap up after the oral answer."
                !introduced ->
                    "Welcome the candidate or resume the existing discussion using recent context."
                idle && !checked && !discussion -> {
                    checked = true
                    "Ask if they want to talk through their approach."
                }
                else -> return null
            }
        pending = false
        replying = true
        introduced = true
        return instruction
    }
}
