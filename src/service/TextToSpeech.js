const { PollyClient, SynthesizeSpeechCommand } = require('@aws-sdk/client-polly');

const MAX_TEXT_LENGTH = 3000; // AWS Polly's character limit

// Define voice mapping for different languages
const VOICE_MAP = {
    en: 'Joanna',
    fr: 'Lea'
};

const ConvertTextToSpeech = async (text, language) => {
    if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) {
        throw new Error('AWS credentials are not configured');
    }

    // Truncate text to maximum allowed length
    const truncatedText = text.slice(0, MAX_TEXT_LENGTH);
    
    // Add ellipsis if text was truncated
    const finalText = truncatedText.length < text.length 
        ? truncatedText.replace(/[.!?][^.!?]*$/, '') + '...' 
        : truncatedText;

    const pollyClient = new PollyClient({
        region: 'us-east-2',
        credentials: {
            accessKeyId: process.env.AWS_ACCESS_KEY_ID,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
        },
    });

    const command = new SynthesizeSpeechCommand({
        Text: finalText,
        OutputFormat: 'mp3',
        VoiceId: language === 'en' ? 'Joanna' : 'Lea',
    });

    try {
        const { AudioStream } = await pollyClient.send(command);
        
        if (!AudioStream) {
            throw new Error('No audio stream returned from Polly');
        }

        // Convert AudioStream to Buffer
        const chunks = [];
        for await (const chunk of AudioStream) {
            chunks.push(chunk);
        }
        return {
            audioBuffer: Buffer.concat(chunks),
            truncated: truncatedText.length < text.length,
            originalLength: text.length,
            truncatedLength: finalText.length
        };

    } catch (error) {
        console.error('Polly synthesis error:', error);
        throw error;
    }
};

module.exports = {
    ConvertTextToSpeech
};