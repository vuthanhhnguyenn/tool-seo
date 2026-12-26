from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class ImageSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).with_name('.env'), extra='ignore',
    )

    opencode_image_api_key: str = ''
    opencode_image_base_url: str = 'https://opencode.ai/inference/google/v1beta'
    opencode_image_model: str = 'gemini-nano-banana-2.1'
    image_provider: str = 'gemini'
    gemini_api_key: str = ''
    gemini_image_model: str = 'gemini-2.5-flash-image'
    muapi_api_key: str = ''
    muapi_image_model: str = 'seedream-5.0-flash-edit'
    openai_api_key: str = ''
    openai_image_model: str = 'gpt-image-2.5-sunburst'
    muse2api_api_key: str = ''
    muse2api_base_url: str = 'http://127.0.0.1:18610/v1'
    hhtech_image_api_key: str = ''
    hhtech_image_base_url: str = 'https://hhtechapi.com/v1'
    text_image_provider: str = 'opencode'
    # Muse Image through OpenRouter; without a key here, the one on the AI settings page is used.
    openrouter_api_key: str = ''
    openrouter_image_model: str = 'meta/muse-image'
    # Lets the computer that runs muse2api take jobs; opens nothing else.
    muse_worker_key: str = ''
    wp_base_url: str = ''
    wp_username: str = ''
    wp_app_password: str = ''
